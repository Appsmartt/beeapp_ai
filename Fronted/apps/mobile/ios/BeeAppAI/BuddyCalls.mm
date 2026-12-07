#import "BuddyCalls.h"

#import <AVFoundation/AVFoundation.h>
#import <CallKit/CallKit.h>
#import <PushKit/PushKit.h>
#import <UserNotifications/UserNotifications.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>

@class BuddyCalls;
static __weak BuddyCalls *eventBridge;

@interface BuddyCalls : RCTEventEmitter <RCTBridgeModule>
@property(nonatomic) BOOL observing;
@end

@interface BuddyCallController : NSObject <PKPushRegistryDelegate, CXProviderDelegate>
@property(nonatomic, strong) PKPushRegistry *registry;
@property(nonatomic, strong) CXProvider *provider;
@property(nonatomic, strong) NSMutableDictionary<NSUUID *, NSDictionary *> *calls;
@property(nonatomic, strong) NSMutableDictionary<NSUUID *, CXAnswerCallAction *> *answers;
@property(nonatomic, strong) NSMutableSet<NSUUID *> *connected;
@property(nonatomic, strong) NSMutableArray<NSDictionary *> *pending;
@property(nonatomic, strong) NSMutableSet<NSUUID *> *retired;
@property(nonatomic, copy) RCTPromiseResolveBlock activation;
@property(nonatomic, strong) NSUUID *activationID;
@property(nonatomic, copy) NSString *token;
@property(nonatomic, copy) NSString *deviceID;
@property(nonatomic, copy) NSString *server;
+ (instancetype)shared;
- (void)emit:(NSString *)action data:(NSDictionary *)payload;
- (void)finish:(NSUUID *)uuid reason:(CXCallEndedReason)reason;
- (void)report:(NSDictionary *)payload fromPush:(BOOL)fromPush completion:(void (^)(void))completion;
- (void)scheduleInvitationCheck:(NSUUID *)uuid endsAt:(NSTimeInterval)endsAt;
@end

@implementation BuddyCallController

+ (instancetype)shared
{
  static BuddyCallController *value;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    value = [BuddyCallController new];
    value.calls = [NSMutableDictionary dictionary];
    value.answers = [NSMutableDictionary dictionary];
    value.connected = [NSMutableSet set];
    value.pending = [NSMutableArray array];
    value.retired = [NSMutableSet set];
    NSUserDefaults *defaults = [NSUserDefaults standardUserDefaults];
    value.deviceID = [defaults stringForKey:@"BuddyCallDeviceSession"];
    value.server = [defaults stringForKey:@"BuddyCallServer"];

    CXProviderConfiguration *configuration;
    if (@available(iOS 14.0, *)) configuration = [[CXProviderConfiguration alloc] init];
    else configuration = [[CXProviderConfiguration alloc] initWithLocalizedName:@"Buddy AI"];
    configuration.supportsVideo = YES;
    configuration.maximumCallsPerCallGroup = 1;
    configuration.maximumCallGroups = 1;
    configuration.supportedHandleTypes = [NSSet setWithObject:@(CXHandleTypeGeneric)];
    configuration.includesCallsInRecents = NO;
    value.provider = [[CXProvider alloc] initWithConfiguration:configuration];
    [value.provider setDelegate:value queue:dispatch_get_main_queue()];
    value.registry = [[PKPushRegistry alloc] initWithQueue:dispatch_get_main_queue()];
    value.registry.delegate = value;
    value.registry.desiredPushTypes = [NSSet setWithObject:PKPushTypeVoIP];
  });
  return value;
}

- (void)emit:(NSString *)action data:(NSDictionary *)payload
{
  NSMutableDictionary *message = [payload mutableCopy];
  message[@"action"] = action;
  if (eventBridge.observing) {
    [eventBridge sendEventWithName:@"BuddyCallEvent" body:message];
  } else {
    [self.pending addObject:message];
    if (self.pending.count > 12) [self.pending removeObjectAtIndex:0];
  }
}

- (void)finish:(NSUUID *)uuid reason:(CXCallEndedReason)reason
{
  if (!uuid || (!self.calls[uuid] && !self.answers[uuid])) return;
  if ([self.activationID isEqual:uuid]) {
    if (self.activation) self.activation(@(NO));
    self.activation = nil;
    self.activationID = nil;
  }
  [self.answers[uuid] fail];
  [self.answers removeObjectForKey:uuid];
  [self.calls removeObjectForKey:uuid];
  [self.connected removeObject:uuid];
  [self.retired addObject:uuid];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 65 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
    [self.retired removeObject:uuid];
  });
  [self.provider reportCallWithUUID:uuid endedAtDate:nil reason:reason];
}

- (void)checkInvitation:(NSUUID *)uuid endsAt:(NSTimeInterval)endsAt
{
  NSDictionary *info = self.calls[uuid];
  if (!info || self.answers[uuid] || [self.connected containsObject:uuid]) return;
  if ([NSDate date].timeIntervalSince1970 >= endsAt) {
    [self finish:uuid reason:CXCallEndedReasonUnanswered];
    return;
  }

  NSString *ticket = info[@"call_ticket"];
  NSURL *url = [NSURL URLWithString:[self.server stringByAppendingString:@"/functions/v1/call-device-action"] ?: @""];
  if (ticket.length && url.host.length) {
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
    request.HTTPMethod = @"POST";
    request.timeoutInterval = 3.5;
    [request setValue:[@"Bearer " stringByAppendingString:ticket] forHTTPHeaderField:@"Authorization"];
    [request setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    request.HTTPBody = [@"{\"action\":\"status\"}" dataUsingEncoding:NSUTF8StringEncoding];
    [[[NSURLSession sharedSession] dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
      dispatch_async(dispatch_get_main_queue(), ^{
        if (self.answers[uuid] || [self.connected containsObject:uuid] || !self.calls[uuid]) return;
        NSInteger status = [(NSHTTPURLResponse *)response statusCode];
        if (status == 409 || status == 401 || status == 403) {
          [self finish:uuid reason:CXCallEndedReasonRemoteEnded];
          return;
        }
        if (!error && status == 200 && data) {
          NSDictionary *detail = [NSJSONSerialization JSONObjectWithData:data options:0 error:nullptr];
          if ([detail isKindOfClass:NSDictionary.class] && [detail[@"can_answer"] isEqual:@(NO)]) {
            [self finish:uuid reason:CXCallEndedReasonAnsweredElsewhere];
            return;
          }
        }
        [self scheduleInvitationCheck:uuid endsAt:endsAt];
      });
    }] resume];
  } else {
    [self scheduleInvitationCheck:uuid endsAt:endsAt];
  }
}

- (void)scheduleInvitationCheck:(NSUUID *)uuid endsAt:(NSTimeInterval)endsAt
{
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 2 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
    [self checkInvitation:uuid endsAt:endsAt];
  });
}

- (void)report:(NSDictionary *)payload fromPush:(BOOL)fromPush completion:(void (^)(void))completion
{
  NSString *key = [payload[@"call_id"] isKindOfClass:NSString.class] ? payload[@"call_id"] : nil;
  NSUUID *uuid = key ? [[NSUUID alloc] initWithUUIDString:key] : nil;
  if (!uuid && !fromPush) { completion(); return; }

  BOOL invalidIdentifier = uuid == nil;
  if (!uuid) uuid = NSUUID.UUID;
  BOOL retired = [self.retired containsObject:uuid];
  BOOL alreadyReported = self.calls[uuid] != nil;
  if (alreadyReported && !fromPush) { completion(); return; }

  NSString *name = [payload[@"caller_name"] isKindOfClass:NSString.class] ? payload[@"caller_name"] : @"Buddy AI";
  CXCallUpdate *update = [CXCallUpdate new];
  update.localizedCallerName = name;
  update.remoteHandle = [[CXHandle alloc] initWithType:CXHandleTypeGeneric value:name];
  update.hasVideo = [payload[@"call_type"] isEqual:@"video"];
  update.supportsHolding = NO;
  update.supportsGrouping = NO;
  update.supportsUngrouping = NO;
  update.supportsDTMF = NO;

  NSDictionary *expected = payload;
  if (alreadyReported && payload[@"call_ticket"]) self.calls[uuid] = payload;
  [self.provider reportNewIncomingCallWithUUID:uuid update:update completion:^(NSError *error) {
    // PushKit must finish only after submitting the call to CallKit.
    completion();
    if (error) return;
    self.calls[uuid] = expected;
    BOOL wrongDevice = fromPush && (!self.deviceID || ![payload[@"device_session_id"] isEqualToString:self.deviceID]);
    if (retired || invalidIdentifier || wrongDevice) {
      [self finish:uuid reason:CXCallEndedReasonRemoteEnded];
      return;
    }
    NSTimeInterval endsAt = 0;
    if ([payload[@"ring_expires_at_ms"] respondsToSelector:@selector(doubleValue)]) {
      endsAt = [payload[@"ring_expires_at_ms"] doubleValue] / 1000.0;
    } else if ([payload[@"ring_expires_at"] isKindOfClass:NSString.class]) {
      NSISO8601DateFormatter *formatter = [NSISO8601DateFormatter new];
      formatter.formatOptions = NSISO8601DateFormatWithInternetDateTime | NSISO8601DateFormatWithFractionalSeconds;
      NSDate *date = [formatter dateFromString:payload[@"ring_expires_at"]];
      if (!date) {
        formatter.formatOptions = NSISO8601DateFormatWithInternetDateTime;
        date = [formatter dateFromString:payload[@"ring_expires_at"]];
      }
      endsAt = date.timeIntervalSince1970;
    }
    [self checkInvitation:uuid endsAt:endsAt];
  }];
}

- (void)pushRegistry:(PKPushRegistry *)registry didUpdatePushCredentials:(PKPushCredentials *)credentials
            forType:(PKPushType)type
{
  const unsigned char *bytes = credentials.token.bytes;
  NSMutableString *token = [NSMutableString stringWithCapacity:credentials.token.length * 2];
  for (NSUInteger index = 0; index < credentials.token.length; index++) [token appendFormat:@"%02x", bytes[index]];
  self.token = token;
  [self emit:@"tokenChanged" data:@{}];
}

- (void)pushRegistry:(PKPushRegistry *)registry didInvalidatePushTokenForType:(PKPushType)type
{
  self.token = nil;
  [self emit:@"tokenChanged" data:@{}];
}

- (void)pushRegistry:(PKPushRegistry *)registry didReceiveIncomingPushWithPayload:(PKPushPayload *)payload
            forType:(PKPushType)type withCompletionHandler:(void (^)(void))completion
{
  [self report:payload.dictionaryPayload fromPush:YES completion:completion];
}

- (void)providerDidReset:(CXProvider *)provider
{
  for (NSUUID *uuid in self.calls.allKeys) {
    [self emit:[self.connected containsObject:uuid] ? @"end" : @"decline" data:self.calls[uuid]];
  }
  [self.calls removeAllObjects];
  [self.answers removeAllObjects];
  [self.connected removeAllObjects];
  if (self.activation) self.activation(@(NO));
  self.activation = nil;
  self.activationID = nil;
}

- (void)provider:(CXProvider *)provider performAnswerCallAction:(CXAnswerCallAction *)action
{
  NSDictionary *payload = self.calls[action.callUUID];
  if (!payload) { [action fail]; return; }
  self.answers[action.callUUID] = action;
  [self emit:@"answer" data:payload];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 20 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
    if (self.answers[action.callUUID]) [self finish:action.callUUID reason:CXCallEndedReasonFailed];
  });
}

- (void)provider:(CXProvider *)provider performEndCallAction:(CXEndCallAction *)action
{
  NSUUID *uuid = action.callUUID;
  NSDictionary *payload = self.calls[uuid];
  if (payload) {
    [self emit:([self.connected containsObject:uuid] || self.answers[uuid]) ? @"end" : @"decline" data:payload];
    [self.answers[uuid] fail];
    [self.answers removeObjectForKey:uuid];
    [self.calls removeObjectForKey:uuid];
    [self.connected removeObject:uuid];
  }
  if ([self.activationID isEqual:uuid]) {
    if (self.activation) self.activation(@(NO));
    self.activation = nil;
    self.activationID = nil;
  }
  [action fulfill];
}

- (void)provider:(CXProvider *)provider didActivateAudioSession:(AVAudioSession *)audioSession
{
  if (self.activation) self.activation(@(YES));
  self.activation = nil;
  self.activationID = nil;
}

@end

void BuddyCallsStart(void) { [BuddyCallController shared]; }

@implementation BuddyCalls

RCT_EXPORT_MODULE(BuddyCalls)
+ (BOOL)requiresMainQueueSetup { return YES; }
- (dispatch_queue_t)methodQueue { return dispatch_get_main_queue(); }
- (NSArray<NSString *> *)supportedEvents { return @[@"BuddyCallEvent"]; }
- (void)startObserving { self.observing = YES; eventBridge = self; }
- (void)stopObserving { self.observing = NO; }

RCT_EXPORT_METHOD(takePendingEvents:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
{
  BuddyCallController *controller = BuddyCallController.shared;
  resolve([controller.pending copy]);
  [controller.pending removeAllObjects];
}

RCT_EXPORT_METHOD(setDeviceSession:(NSString *)identifier server:(NSString *)server)
{
  BuddyCallController *controller = BuddyCallController.shared;
  if (controller.deviceID && ![controller.deviceID isEqualToString:identifier]) {
    for (NSUUID *uuid in controller.calls.allKeys) [controller finish:uuid reason:CXCallEndedReasonRemoteEnded];
  }
  if ((id)identifier == NSNull.null) identifier = nil;
  if ((id)server == NSNull.null) server = nil;
  controller.deviceID = identifier;
  controller.server = [server hasSuffix:@"/"] ? [server substringToIndex:server.length - 1] : server;
  NSUserDefaults *defaults = [NSUserDefaults standardUserDefaults];
  [defaults setObject:identifier forKey:@"BuddyCallDeviceSession"];
  [defaults setObject:controller.server forKey:@"BuddyCallServer"];
}

RCT_EXPORT_METHOD(getVoipRegistration:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
{
  NSString *token = BuddyCallController.shared.token;
  NSString *environment = [NSBundle.mainBundle objectForInfoDictionaryKey:@"BuddyAPNSEnvironment"];
  resolve(@{ @"token": token ?: NSNull.null, @"environment": environment ?: @"production" });
}

RCT_EXPORT_METHOD(requestNotificationPermission:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
{
  [UNUserNotificationCenter.currentNotificationCenter
    requestAuthorizationWithOptions:UNAuthorizationOptionAlert | UNAuthorizationOptionSound | UNAuthorizationOptionBadge
    completionHandler:^(BOOL granted, NSError *error) { resolve(@(granted)); }];
}

RCT_EXPORT_METHOD(presentIncoming:(NSDictionary *)payload)
{
  [BuddyCallController.shared report:payload fromPush:NO completion:^{}];
}

RCT_EXPORT_METHOD(dismissIncomingCall:(NSString *)callID)
{
  [BuddyCallController.shared finish:[[NSUUID alloc] initWithUUIDString:callID] reason:CXCallEndedReasonRemoteEnded];
}

RCT_EXPORT_METHOD(completeAnswer:(NSString *)callID accepted:(BOOL)accepted
                  resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
{
  BuddyCallController *controller = BuddyCallController.shared;
  NSUUID *uuid = [[NSUUID alloc] initWithUUIDString:callID];
  CXAnswerCallAction *action = uuid ? controller.answers[uuid] : nil;
  if (!action || !accepted) {
    if (uuid && !accepted) [controller finish:uuid reason:CXCallEndedReasonFailed];
    resolve(@(NO));
    return;
  }

  NSError *error = nil;
  [AVAudioSession.sharedInstance setCategory:AVAudioSessionCategoryPlayAndRecord
    mode:AVAudioSessionModeVoiceChat options:AVAudioSessionCategoryOptionAllowBluetooth error:&error];
  if (error) {
    [controller finish:uuid reason:CXCallEndedReasonFailed];
    resolve(@(NO));
    return;
  }

  controller.activation = resolve;
  controller.activationID = uuid;
  [controller.connected addObject:uuid];
  [controller.answers removeObjectForKey:uuid];
  [action fulfill];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 6 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
    if ([controller.activationID isEqual:uuid]) [controller finish:uuid reason:CXCallEndedReasonFailed];
  });
}

@end
