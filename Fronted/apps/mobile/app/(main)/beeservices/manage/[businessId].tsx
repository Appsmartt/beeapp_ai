import {
  ActivityIndicator,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ArrowLeft,
  BadgeCheck,
  BarChart3,
  Building2,
  CalendarDays,
  CreditCard,
  FileCheck2,
  MapPin,
  Settings2,
} from 'lucide-react-native';
import {
  useCallback,
  useEffect,
  useState,
} from 'react';
import {
  useModuleNav,
  useScreenParams,
} from '../../../../src/components/embedded/EmbeddedNavContext';

import {
  LIST_CACHE_TTL,
  ownedCommercialProfileCacheKey,
} from '@beeapp/api-client';
import type {
  CommercialOwnedProfile,
  GetOwnedCommercialProfileResponse,
} from '@beeapp/shared-types';

import { paintCachedValue } from '../../../../src/hooks/useCachedResource';

import CommercialLogoAvatar from '../../../../src/components/buddyservices/CommercialLogoAvatar';
import ScreenSafeArea from '../../../../src/components/layout/ScreenSafeArea';
import {
  toCommercialUiError,
} from '../../../../src/features/buddyservices/commercialErrors';
import {
  hasConfiguredBusinessHours,
} from '../../../../src/features/buddyservices/commercialReservationDateTime';
import {
  buddyServicesManageCatalogsRoute,
  buddyServicesManageHoursRoute,
  buddyServicesManageMetricsRoute,
  buddyServicesManageOperationRoute,
  buddyServicesManagePaymentMethodsRoute,
  buddyServicesManageProfileRoute,
  buddyServicesManageVerificationRoute,
} from '../../../../src/features/buddyservices/commercialRoutes';
import {
  loadOwnedCommercialProfile,
} from '../../../../src/services/commercialService';


function publicationLabel(
  profile: CommercialOwnedProfile,
): string {
  if (profile.publication_status === 'published') {
    return 'Publicado';
  }

  if (profile.publication_status === 'paused') {
    return 'Pausado';
  }

  if (profile.publication_status === 'archived') {
    return 'Archivado';
  }

  if (profile.publication_status === 'draft') {
    return 'Borrador';
  }

  return 'Suspendido';
}

export default function BuddyServicesManageBusinessScreen() {
  const router = useModuleNav();
  const params = useScreenParams() as {
    businessId?: string | string[];
  };

  const businessId = Array.isArray(params.businessId)
    ? params.businessId[0]
    : params.businessId;

  const [profile, setProfile] = useState<
    CommercialOwnedProfile | null
  >(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<
    string | null
  >(null);

  const loadProfile = useCallback(async () => {
    const normalizedBusinessId = String(businessId || '').trim();

    if (!normalizedBusinessId) {
      setErrorMessage(
        'No fue posible identificar el negocio solicitado.',
      );
      setIsLoading(false);
      return;
    }

    setErrorMessage(null);

    const painted = await paintCachedValue<
      GetOwnedCommercialProfileResponse
    >(
      ownedCommercialProfileCacheKey(normalizedBusinessId),
      LIST_CACHE_TTL.stable,
      (cached) => {
        setProfile(cached.profile);
      },
    );

    if (!painted) {
      setIsLoading(true);
    }

    try {
      const response = await loadOwnedCommercialProfile(
        normalizedBusinessId,
      );

      setProfile(response.profile);
    } catch (error) {
      const uiError = toCommercialUiError(error);

      setErrorMessage(uiError.message);
      setProfile(null);
    } finally {
      setIsLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  return (
    <ScreenSafeArea
      style={{
        backgroundColor: '#FFFCF9',
        flex: 1,
      }}
    >
      <View
        style={{
          alignItems: 'center',
          flexDirection: 'row',
          justifyContent: 'space-between',
          paddingHorizontal: 20,
          paddingTop: 10,
        }}
      >
        {router.canGoBack ? (
          <TouchableOpacity
            accessibilityLabel="Volver a mis negocios"
            accessibilityRole="button"
            activeOpacity={0.8}
            onPress={() => router.back()}
            style={{
              alignItems: 'center',
              backgroundColor: '#F4EDF9',
              borderRadius: 14,
              height: 42,
              justifyContent: 'center',
              width: 42,
            }}
          >
            <ArrowLeft
              color="#3D245E"
              size={21}
            />
          </TouchableOpacity>
        ) : null}

        <View
          style={{
            flex: 1,
            marginLeft: router.canGoBack ? 12 : 0,
          }}
        >
          <Text
            style={{
              color: '#88709E',
              fontSize: 11,
              fontWeight: '900',
              letterSpacing: 0.7,
            }}
          >
            OPERACIÓN COMERCIAL
          </Text>

          <Text
            style={{
              color: '#261743',
              fontSize: 24,
              fontWeight: '900',
              letterSpacing: -0.5,
              marginTop: 2,
            }}
          >
            Gestión
          </Text>
        </View>

        {router.canGoBack ? (
          <View
            style={{
              width: 42,
            }}
          />
        ) : null}
      </View>

      {isLoading ? (
        <View
          style={{
            alignItems: 'center',
            flex: 1,
            justifyContent: 'center',
          }}
        >
          <ActivityIndicator
            color="#7427D5"
            size="large"
          />

          <Text
            style={{
              color: '#786593',
              fontSize: 14,
              marginTop: 15,
            }}
          >
            Verificando acceso al negocio…
          </Text>
        </View>
      ) : errorMessage || !profile ? (
        <View
          style={{
            alignItems: 'center',
            flex: 1,
            justifyContent: 'center',
            paddingHorizontal: 30,
          }}
        >
          <Building2
            color="#7427D5"
            size={34}
          />

          <Text
            style={{
              color: '#261743',
              fontSize: 19,
              fontWeight: '800',
              marginTop: 16,
              textAlign: 'center',
            }}
          >
            No fue posible abrir este negocio
          </Text>

          <Text
            style={{
              color: '#786593',
              fontSize: 14,
              lineHeight: 21,
              marginTop: 9,
              textAlign: 'center',
            }}
          >
            {errorMessage || 'El negocio no está disponible.'}
          </Text>

          <TouchableOpacity
            accessibilityLabel="Reintentar cargar negocio"
            accessibilityRole="button"
            activeOpacity={0.82}
            onPress={() => {
              void loadProfile();
            }}
            style={{
              backgroundColor: '#7427D5',
              borderRadius: 13,
              marginTop: 22,
              paddingHorizontal: 18,
              paddingVertical: 13,
            }}
          >
            <Text
              style={{
                color: '#FFFFFF',
                fontSize: 14,
                fontWeight: '800',
              }}
            >
              Reintentar
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{
            paddingBottom: 118,
            paddingHorizontal: 20,
            paddingTop: 20,
          }}
          showsVerticalScrollIndicator={false}
        >
          <View
            style={{
              backgroundColor: '#261743',
              borderRadius: 22,
              padding: 20,
            }}
          >
            <View
              style={{
                alignItems: 'center',
                flexDirection: 'row',
              }}
            >
              <View
                style={{
                  flex: 1,
                  minWidth: 0,
                  paddingRight: 16,
                }}
              >
                <Text
                  style={{
                    color: '#DCC8FF',
                    fontSize: 12,
                    fontWeight: '800',
                    textTransform: 'uppercase',
                  }}
                >
                  Gestionando
                </Text>

                <View
                  style={{
                    alignItems: 'center',
                    flexDirection: 'row',
                    marginTop: 5,
                  }}
                >
                  <Text
                    numberOfLines={2}
                    style={{
                      color: '#FFFFFF',
                      flex: 1,
                      fontSize: 22,
                      fontWeight: '900',
                    }}
                  >
                    {profile.display_name}
                  </Text>
                  {profile.verification_status === 'verified'
                    && profile.verification_badge_visible ? (
                    <BadgeCheck
                      accessibilityLabel="Negocio verificado"
                      color="#EDE4FF"
                      fill="#C4B5FD"
                      size={22}
                      style={{ marginLeft: 8 }}
                    />
                  ) : null}
                </View>

                <View
                  style={{
                    alignItems: 'center',
                    flexDirection: 'row',
                    marginTop: 10,
                  }}
                >
                  <MapPin
                    color="#DCC8FF"
                    size={15}
                  />

                  <Text
                    numberOfLines={1}
                    style={{
                      color: '#EDE4FF',
                      fontSize: 13,
                      marginLeft: 5,
                    }}
                  >
                    {`${profile.city}, ${profile.country_code}`}
                  </Text>
                </View>

                <Text
                  style={{
                    color: '#C7F2D6',
                    fontSize: 13,
                    fontWeight: '800',
                    marginTop: 12,
                  }}
                >
                  {publicationLabel(profile)}
                </Text>
              </View>

              <CommercialLogoAvatar
                displayName={profile.display_name}
                logoFileId={profile.logo_file_id}
                size={72}
              />
            </View>
            </View>

          <Text
            style={{
              color: '#261743',
              fontSize: 17,
              fontWeight: '900',
              marginBottom: 11,
              marginTop: 24,
            }}
          >
            Administración
          </Text>

          <TouchableOpacity
            accessibilityHint="Consulta el dinero ganado, las ventas y los productos o servicios más vendidos"
            accessibilityLabel="Métricas del negocio"
            accessibilityRole="button"
            activeOpacity={0.82}
            onPress={() => {
              router.push(
                buddyServicesManageMetricsRoute(profile.id),
              );
            }}
            style={{
              backgroundColor: '#FFFFFF',
              borderColor: '#EAE3F0',
              borderRadius: 18,
              borderWidth: 1,
              marginBottom: 12,
              padding: 16,
              shadowColor: '#38294E',
              shadowOffset: {
                width: 0,
                height: 3,
              },
              shadowOpacity: 0.05,
              shadowRadius: 10,
              elevation: 2,
            }}
          >
            <View
              style={{
                alignItems: 'center',
                flexDirection: 'row',
              }}
            >
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: '#F6EAFE',
                  borderRadius: 12,
                  height: 42,
                  justifyContent: 'center',
                  width: 42,
                }}
              >
                <BarChart3
                  color="#7427D5"
                  size={20}
                />
              </View>

              <View
                style={{
                  flex: 1,
                  marginLeft: 12,
                }}
              >
                <Text
                  style={{
                    color: '#261743',
                    fontSize: 15,
                    fontWeight: '800',
                  }}
                >
                  Métricas del negocio
                </Text>

                <Text
                  style={{
                    color: '#786593',
                    fontSize: 12,
                    lineHeight: 18,
                    marginTop: 3,
                  }}
                >
                  Dinero ganado, ventas y lo más vendido por día, semana o mes.
                </Text>
              </View>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityHint="Edita datos públicos y contacto del negocio"
            accessibilityLabel="Perfil del negocio"
            accessibilityRole="button"
            activeOpacity={0.82}
            onPress={() => {
              router.push(
                buddyServicesManageProfileRoute(profile.id),
              );
            }}
            style={{
              backgroundColor: '#FFFFFF',
              borderColor: '#EAE3F0',
              borderRadius: 18,
              borderWidth: 1,
              marginBottom: 12,
              padding: 16,
              shadowColor: '#38294E',
              shadowOffset: {
                width: 0,
                height: 3,
              },
              shadowOpacity: 0.05,
              shadowRadius: 10,
              elevation: 2,
            }}
          >
            <View
              style={{
                alignItems: 'center',
                flexDirection: 'row',
              }}
            >
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: '#F6EAFE',
                  borderRadius: 12,
                  height: 42,
                  justifyContent: 'center',
                  width: 42,
                }}
              >
                <Settings2
                  color="#7427D5"
                  size={20}
                />
              </View>

              <View
                style={{
                  flex: 1,
                  marginLeft: 12,
                }}
              >
                <Text
                  style={{
                    color: '#261743',
                    fontSize: 15,
                    fontWeight: '800',
                  }}
                >
                  Perfil del negocio
                </Text>

                <Text
                  style={{
                    color: '#786593',
                    fontSize: 12,
                    lineHeight: 18,
                    marginTop: 3,
                  }}
                >
                  Datos públicos, contacto y modalidades.
                </Text>
              </View>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityHint="Organiza los catálogos activos y archivados de tu negocio"
            accessibilityLabel="Catálogos del negocio"
            accessibilityRole="button"
            activeOpacity={0.82}
            onPress={() => {
              router.push(
                buddyServicesManageCatalogsRoute(profile.id),
              );
            }}
            style={{
              backgroundColor: '#FFFFFF',
              borderColor: '#EAE3F0',
              borderRadius: 18,
              borderWidth: 1,
              marginBottom: 12,
              padding: 16,
              shadowColor: '#38294E',
              shadowOffset: {
                width: 0,
                height: 3,
              },
              shadowOpacity: 0.05,
              shadowRadius: 10,
              elevation: 2,
            }}
          >
            <View
              style={{
                alignItems: 'center',
                flexDirection: 'row',
              }}
            >
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: '#F6EAFE',
                  borderRadius: 12,
                  height: 42,
                  justifyContent: 'center',
                  width: 42,
                }}
              >
                <Building2
                  color="#7427D5"
                  size={20}
                />
              </View>

              <View
                style={{
                  flex: 1,
                  marginLeft: 12,
                }}
              >
                <Text
                  style={{
                    color: '#261743',
                    fontSize: 15,
                    fontWeight: '800',
                  }}
                >
                  Catálogos del negocio
                </Text>

                <Text
                  style={{
                    color: '#786593',
                    fontSize: 12,
                    lineHeight: 18,
                    marginTop: 3,
                  }}
                >
                  Organiza y administra tus catálogos activos y archivados.
                </Text>
              </View>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityHint="Asigna o modifica los días y horas de atención"
            accessibilityLabel="Horario del negocio"
            accessibilityRole="button"
            activeOpacity={0.82}
            onPress={() => {
              const targetRoute = buddyServicesManageHoursRoute(
                profile.id,
              );

              console.log(
                '[BEEAPP_HOURS_DEBUG] Navegando a horario del negocio',
                {
                  businessId: profile.id,
                  targetRoute,
                },
              );

              router.push(targetRoute);
            }}
            style={{
              backgroundColor: '#FFFFFF',
              borderColor: '#EAE3F0',
              borderRadius: 18,
              borderWidth: 1,
              marginBottom: 12,
              padding: 16,
              shadowColor: '#38294E',
              shadowOffset: {
                width: 0,
                height: 3,
              },
              shadowOpacity: 0.05,
              shadowRadius: 10,
              elevation: 2,
            }}
          >
            <View
              style={{
                alignItems: 'center',
                flexDirection: 'row',
              }}
            >
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: '#F6EAFE',
                  borderRadius: 12,
                  height: 42,
                  justifyContent: 'center',
                  width: 42,
                }}
              >
                <CalendarDays
                  color="#7427D5"
                  size={20}
                />
              </View>

              <View
                style={{
                  flex: 1,
                  marginLeft: 12,
                }}
              >
                <View
                  style={{
                    alignItems: 'center',
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <Text
                    style={{
                      color: '#261743',
                      fontSize: 15,
                      fontWeight: '800',
                    }}
                  >
                    Horario del negocio
                  </Text>

                  {!hasConfiguredBusinessHours(profile.hours) ? (
                    <View
                      style={{
                        backgroundColor: '#FFF3E0',
                        borderColor: '#F5C478',
                        borderRadius: 999,
                        borderWidth: 1,
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                      }}
                    >
                      <Text
                        style={{
                          color: '#9A5400',
                          fontSize: 10,
                          fontWeight: '800',
                        }}
                      >
                        Sin configurar
                      </Text>
                    </View>
                  ) : null}
                </View>

                <Text
                  style={{
                    color: '#786593',
                    fontSize: 12,
                    lineHeight: 18,
                    marginTop: 3,
                  }}
                >
                  {hasConfiguredBusinessHours(profile.hours)
                    ? 'Define los días y horas en que atiendes a tus clientes. Tus productos o servicios solo se mostrarán en Buddy Services durante tu horario activo.'
                    : 'Configura al menos un día abierto para que tus productos o servicios aparezcan disponibles en Buddy Services.'}
                </Text>
              </View>
            </View>
          </TouchableOpacity>

<TouchableOpacity
            accessibilityHint="Configura los métodos y datos de pago para tus clientes"
            accessibilityLabel="Métodos de pago"
            accessibilityRole="button"
            activeOpacity={0.82}
            onPress={() => {
              router.push(
                buddyServicesManagePaymentMethodsRoute(
                  profile.id,
                ),
              );
            }}
            style={{
              backgroundColor: '#FFFFFF',
              borderColor: '#EAE3F0',
              borderRadius: 18,
              borderWidth: 1,
              marginBottom: 12,
              padding: 16,
              shadowColor: '#38294E',
              shadowOffset: {
                width: 0,
                height: 3,
              },
              shadowOpacity: 0.05,
              shadowRadius: 10,
              elevation: 2,
            }}
          >
            <View
              style={{
                alignItems: 'center',
                flexDirection: 'row',
              }}
            >
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: '#F6EAFE',
                  borderRadius: 12,
                  height: 42,
                  justifyContent: 'center',
                  width: 42,
                }}
              >
                <CreditCard
                  color="#7427D5"
                  size={20}
                />
              </View>

              <View
                style={{
                  flex: 1,
                  marginLeft: 12,
                }}
              >
                <Text
                  style={{
                    color: '#261743',
                    fontSize: 15,
                    fontWeight: '800',
                  }}
                >
                  Métodos de pago
                </Text>

                <Text
                  style={{
                    color: '#786593',
                    fontSize: 12,
                    lineHeight: 18,
                    marginTop: 3,
                  }}
                >
                  Configura los datos e instrucciones de pago que verán tus clientes al comprar.
                </Text>
              </View>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityHint="Solicita la verificación del negocio y consulta el estado de tu solicitud"
            accessibilityLabel="Verificación"
            accessibilityRole="button"
            activeOpacity={0.82}
            onPress={() => {
              router.push(
                buddyServicesManageVerificationRoute(profile.id),
              );
            }}
            style={{
              backgroundColor: '#FFFFFF',
              borderColor: '#EAE3F0',
              borderRadius: 18,
              borderWidth: 1,
              marginBottom: 12,
              padding: 16,
              shadowColor: '#38294E',
              shadowOffset: {
                width: 0,
                height: 3,
              },
              shadowOpacity: 0.05,
              shadowRadius: 10,
              elevation: 2,
            }}
          >
            <View
              style={{
                alignItems: 'center',
                flexDirection: 'row',
              }}
            >
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: '#F0E8FA',
                  borderRadius: 12,
                  height: 42,
                  justifyContent: 'center',
                  width: 42,
                }}
              >
                <FileCheck2
                  color="#6D3FA9"
                  size={20}
                />
              </View>

              <View
                style={{
                  flex: 1,
                  marginLeft: 12,
                }}
              >
                <Text
                  style={{
                    color: '#261743',
                    fontSize: 15,
                    fontWeight: '800',
                  }}
                >
                  Verificación
                </Text>

                <Text
                  style={{
                    color: '#786593',
                    fontSize: 12,
                    lineHeight: 18,
                    marginTop: 3,
                  }}
                >
                  Solicita la verificación de tu negocio y consulta el estado de tu solicitud.
                </Text>
              </View>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityHint="Configura disponibilidad, holds y costo de domicilio"
            accessibilityLabel="Operación y disponibilidad"
            accessibilityRole="button"
            activeOpacity={0.82}
            onPress={() => {
              router.push(
                buddyServicesManageOperationRoute(profile.id),
              );
            }}
            style={{
              backgroundColor: '#FFFFFF',
              borderColor: '#EAE3F0',
              borderRadius: 18,
              borderWidth: 1,
              marginBottom: 12,
              padding: 16,
              shadowColor: '#38294E',
              shadowOffset: {
                width: 0,
                height: 3,
              },
              shadowOpacity: 0.05,
              shadowRadius: 10,
              elevation: 2,
            }}
          >
            <View
              style={{
                alignItems: 'center',
                flexDirection: 'row',
              }}
            >
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: '#F6EAFE',
                  borderRadius: 12,
                  height: 42,
                  justifyContent: 'center',
                  width: 42,
                }}
              >
                <CalendarDays
                  color="#7427D5"
                  size={20}
                />
              </View>

              <View
                style={{
                  flex: 1,
                  marginLeft: 12,
                }}
              >
                <Text
                  style={{
                    color: '#261743',
                    fontSize: 15,
                    fontWeight: '800',
                  }}
                >
                  Operación y disponibilidad
                </Text>

                <Text
                  style={{
                    color: '#786593',
                    fontSize: 12,
                    lineHeight: 18,
                    marginTop: 3,
                  }}
                >
                  Configura disponibilidad, precios y reglas de reserva.
                </Text>
              </View>
            </View>
          </TouchableOpacity>
        </ScrollView>
      )}
    </ScreenSafeArea>
  );
}
