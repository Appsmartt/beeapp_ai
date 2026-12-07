import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  } from 'react';
import {
ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { appAlert } from '../../../../../../src/components/feedback/appAlert';
import {
ArrowLeft,
CalendarClock,
ChevronLeft,
ChevronRight,
Clock3,
ClipboardList,
Package,
Wrench,
X,
} from 'lucide-react-native';
import * as WebBrowser from 'expo-web-browser';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import {
  useModuleNav,
  useScreenParams,
} from '../../../../../../src/components/embedded/EmbeddedNavContext';

import type {
CommercialRequestDetail,
CommercialRequestDetailContext,
CommercialRequestTimeline,
} from '@beeapp/shared-types';

import ScreenSafeArea from '../../../../../../src/components/layout/ScreenSafeArea';
import {
toCommercialUiError,
type CommercialUiError,
} from '../../../../../../src/features/buddyservices/commercialErrors';
import {
buddyServicesManageRequestsRoute,
} from '../../../../../../src/features/buddyservices/commercialRoutes';
import {
getCommercialRequestItemFinalPriceLabel,
getCommercialRequestItemLabel,
getCommercialRequestItemLifecycleLabel,
getCommercialRequestItemPriceLabel,
getCommercialRequestItemStockLabel,
getCommercialRequestItemsTitle,
getCommercialRequestLineComment,
getCommercialRequestTotalLabel,
getCommercialRequestTotalState,
} from '../../../../../../src/features/buddyservices/commercialRequestDetailPresentation';
import {
presentCommercialReservation,
} from '../../../../../../src/features/buddyservices/commercialReservationPresentation';
import {
formatCommercialReservationDateTime,
toCommercialReservationStartsAtIso,
} from '../../../../../../src/features/buddyservices/commercialReservationDateTime';
import {
acceptCommercialFixedRequestItem,
acceptCommercialItemProposal,
closeCommercialRequestItem,
confirmOwnedCommercialPayment,
transitionOwnedCommercialRequest,
createCommercialItemProposal,
createCommercialReservationHoldForRequest,
loadCommercialPaymentProofAccess,
loadCommercialRequestFormalDetail,
reviewOwnedCommercialPaymentProof,
updateCommercialItemOperationalStatus,
withdrawCommercialItemProposal,
withdrawCommercialProposal,
} from '../../../../../../src/services/commercialService';

function formatPaymentConfirmationMoment(isoValue: string): string {
const date = new Date(isoValue);
if (Number.isNaN(date.getTime())) return 'la fecha y hora del servicio';
return new Intl.DateTimeFormat('es-CO', {
day: 'numeric',
month: 'long',
hour: '2-digit',
minute: '2-digit',
}).format(date);
}

function normalizeParam(
value: string | string[] | undefined,
): string {
if (Array.isArray(value)) {
return String(value[0] || '').trim();
}

return String(value || '').trim();
}

function formatCop(
amount: number | null,
): string {
if (amount === null) {
return 'Pendiente de confirmación';
}

return new Intl.NumberFormat(
'es-CO',
{
currency: 'COP',
maximumFractionDigits: 0,
style: 'currency',
},
).format(amount);
}

function modalityLabel(value: string | null): string {
const labels: Record<string, string> = {
at_establishment: 'En establecimiento',
in_person: 'Presencial',
virtual: 'Virtual',
home_visit: 'Visita a domicilio',
delivery: 'Entrega a domicilio',
pickup: 'Recoger en negocio',
phone_call: 'Llamada telefónica',
buddy_chat: 'Chat Buddy',
};

return value ? labels[value] || value : 'Por confirmar';
}

function statusLabel(value: string): string {
const labels: Record<string, string> = {
draft: 'Borrador',
submitted: 'Solicitud enviada',
under_review: 'En revisión',
proposal_sent: 'Propuesta enviada',
accepted: 'Aceptada',
payment_pending: 'Pago pendiente',
payment_submitted: 'Pago enviado',
confirmed: 'Confirmada',
completed: 'Completada',
rejected: 'Rechazada',
cancelled: 'Cancelada',
expired: 'Vencida',
disputed: 'En disputa',
};

return labels[value] || value;
}

function formatTimelineDate(
value: string,
): string {
const date = new Date(value);

if (Number.isNaN(date.getTime())) {
return 'Fecha no disponible';
}

return new Intl.DateTimeFormat(
'es-CO',
{
dateStyle: 'medium',
timeStyle: 'short',
},
).format(date);
}

function getOriginalBookingTerm(
item: CommercialRequestDetail['items'][number],
key: 'requested_starts_at' | 'requested_ends_at' | 'timezone',
): string | null {
const value = item.original_terms?.[key];

return typeof value === 'string' && value.trim()
? value.trim()
: null;
}

function getLocalDateAndTime(
value: string | null,
timezone: string | null,
): { date: string; time: string } | null {
if (!value || !timezone) {
return null;
}

const date = new Date(value);

if (Number.isNaN(date.getTime())) {
return null;
}

const parts = new Intl.DateTimeFormat(
'en-CA',
{
day: '2-digit',
hour: '2-digit',
hour12: false,
minute: '2-digit',
month: '2-digit',
timeZone: timezone,
year: 'numeric',
},
).formatToParts(date);

const getPart = (type: string): string => (
parts.find((part) => part.type === type)?.value || ''
);

const year = getPart('year');
const month = getPart('month');
const day = getPart('day');
const hour = getPart('hour');
const minute = getPart('minute');

if (!year || !month || !day || !hour || !minute) {
return null;
}

return {
date: `${year}-${month}-${day}`,
time: `${hour}:${minute}`,
};
}

function proposalStatusLabel(status: string): string {
const labels: Record<string, string> = {
pending: 'Pendiente',
accepted: 'Aceptada',
rejected: 'Rechazada',
superseded: 'Reemplazada',
expired: 'Vencida',
withdrawn: 'Retirada',
};

return labels[status] || status;
}

function timelineEventLabel(eventType: string): string {
const labels: Record<string, string> = {
request_submitted: 'Solicitud recibida',
request_under_review: 'Solicitud en revisión',
request_accepted: 'Solicitud aceptada',
request_rejected: 'Solicitud rechazada',
request_cancelled: 'Solicitud cancelada',
request_completed: 'Solicitud completada',
proposal_created: 'Propuesta creada',
proposal_received: 'Propuesta enviada',
proposal_accepted: 'Propuesta aceptada',
proposal_rejected: 'Propuesta rechazada',
proposal_withdrawn: 'Propuesta retirada',
payment_requested: 'Pago solicitado',
payment_proof_submitted: 'Comprobante enviado',
payment_proof_rejected: 'Comprobante rechazado',
payment_proof_confirmed: 'Comprobante confirmado',
};

return labels[eventType] || 'Actualización de solicitud';
}

export default function BuddyServicesManageRequestDetailScreen() {
const router = useModuleNav();
const params = useScreenParams() as {
businessId?: string | string[];
requestId?: string | string[];
};

const businessId = normalizeParam(params.businessId);
const requestId = normalizeParam(params.requestId);

const [requestDetail, setRequestDetail] = useState<
CommercialRequestDetail | null
>(null);

const isMixedRequest = requestDetail?.request_type === 'mixed_request';
const [timeline, setTimeline] = useState<
CommercialRequestTimeline | null
>(null);
const [formalContext, setFormalContext] = useState<
CommercialRequestDetailContext | null
>(null);
const [loading, setLoading] = useState(true);
const [refreshing, setRefreshing] = useState(false);
const [error, setError] = useState<CommercialUiError | null>(
null,
);
const [actionError, setActionError] = useState<
CommercialUiError | null
>(null);
const [pendingAction, setPendingAction] = useState<
string | null
>(null);
const [holdLocalDate, setHoldLocalDate] = useState('');
const [holdLocalTime, setHoldLocalTime] = useState('');
const [holdTimezone, setHoldTimezone] = useState('');
const [expandedItemProposalId, setExpandedItemProposalId] = useState<
string | null
>(null);
const [itemProposalQuantity, setItemProposalQuantity] = useState('');
const [itemProposalUnitPrice, setItemProposalUnitPrice] = useState('');
const [itemProposalLocalDate, setItemProposalLocalDate] = useState('');
const [itemProposalLocalStartTime, setItemProposalLocalStartTime] = useState('');
const [itemProposalLocalEndTime, setItemProposalLocalEndTime] = useState('');
const [itemProposalTimezone, setItemProposalTimezone] = useState('');
const [isItemProposalDatePickerVisible, setIsItemProposalDatePickerVisible] = useState(false);
const [isItemProposalTimePickerVisible, setIsItemProposalTimePickerVisible] = useState(false);
const [itemProposalCalendarMonth, setItemProposalCalendarMonth] = useState(() => {
const now = new Date();
return new Date(now.getFullYear(), now.getMonth(), 1);
});
const [pendingItemProposalDate, setPendingItemProposalDate] = useState('');
const [itemProposalNote, setItemProposalNote] = useState('');
const [proofRejectionReason, setProofRejectionReason] = useState('');
const [expandedProofId, setExpandedProofId] = useState<string | null>(
null,
);
const [proofAccessName, setProofAccessName] = useState<string | null>(
null,
);

const loadRequest = useCallback(async () => {
if (!businessId || !requestId) {
setError({
title: 'Solicitud no identificada',
message: 'No fue posible identificar el negocio o la solicitud.',
retryable: false,
});
setLoading(false);
return;
}

setLoading(true);
setError(null);

try {
const response = await loadCommercialRequestFormalDetail(
requestId,
);

if (
response.request.commercial_profile_id
!== businessId
) {
setError({
title: 'Sin acceso',
message: (
'Esta solicitud no pertenece al negocio que estás '
+ 'gestionando.'
),
retryable: false,
});
setRequestDetail(null);
setFormalContext(null);
setTimeline(null);
return;
}

setRequestDetail(response.request);
setFormalContext(response.context);
setTimeline(response.context.timeline);
setHoldTimezone((currentTimezone) => (
currentTimezone.trim()
|| response.context.business.timezone
|| response.context.reservation?.timezone
|| 'America/Bogota'
));
} catch (loadError) {
setError(toCommercialUiError(loadError));
setRequestDetail(null);
setFormalContext(null);
setTimeline(null);
} finally {
setLoading(false);
}
}, [
businessId,
requestId,
]);
useEffect(() => {
void loadRequest();
}, [loadRequest]);

const handleRefresh = useCallback(async () => {
setRefreshing(true);

try {
await loadRequest();
} finally {
setRefreshing(false);
}
}, [loadRequest]);

const handleBack = useCallback(() => {
if (router.canGoBack) {
router.back();
return;
}

if (businessId) {
router.replace(
buddyServicesManageRequestsRoute(businessId),
);
}
}, [
businessId,
router,
]);

const runAction = useCallback(async (
actionKey: string,
operation: () => Promise<unknown>,
successMessage: string,
) => {
setPendingAction(actionKey);
setActionError(null);

try {
await operation();
appAlert('Solicitud actualizada', successMessage);
await loadRequest();
} catch (actionErrorValue) {
setActionError(toCommercialUiError(actionErrorValue));
} finally {
setPendingAction(null);
}
}, [loadRequest]);

const normalizeCopInput = (value: string): string => (
value.replace(/[^0-9]/g, '')
);

const formatCopInput = (value: string): string => {
const digits = normalizeCopInput(value);

if (!digits) {
return '';
}

return Number(digits).toLocaleString('es-CO');
};

const parseProposalAmount = (
value: string,
fieldLabel: string,
): number | null => {
const normalizedValue = normalizeCopInput(value);

if (!normalizedValue) {
return null;
}

const parsedAmount = Number(normalizedValue);

if (
!Number.isFinite(parsedAmount)
|| parsedAmount < 0
|| !Number.isInteger(parsedAmount)
) {
throw new Error(
`${fieldLabel} debe ser un número entero igual o mayor que cero.`,
);
}

return parsedAmount;
};

const handleCreateReservationHold = useCallback(() => {
if (!formalContext?.permissions.can_create_reservation_hold) {
return;
}

void runAction(
'create-hold',
async () => {
const startsAt = toCommercialReservationStartsAtIso({
localDate: holdLocalDate,
localTime: holdLocalTime,
timezone: holdTimezone,
});

return createCommercialReservationHoldForRequest(
requestId,
{
starts_at: startsAt,
timezone: holdTimezone.trim(),
},
);
},
'El hold temporal fue creado. Su vencimiento se muestra en la reserva.',
);
}, [
formalContext?.permissions.can_create_reservation_hold,
holdLocalDate,
holdLocalTime,
holdTimezone,
requestId,
runAction,
]);

const confirmPaymentReceived = useCallback(() => {
if (!formalContext?.permissions.can_confirm_payment) return;

appAlert(
'Confirmar pago recibido',
'El dinero se sumará a las métricas del negocio solo si confirmas que ya lo recibiste.',
[
{
text: 'Volver',
style: 'cancel',
},
{
text: 'Confirmar pago recibido',
onPress: () => {
void runAction(
'confirm-payment',
() => confirmOwnedCommercialPayment(requestId),
'El pago quedó confirmado y la venta se sumó a tus métricas.',
);
},
},
],
);
}, [
formalContext?.permissions.can_confirm_payment,
requestId,
runAction,
]);

const confirmOrderUnpaid = useCallback(() => {
if (!formalContext?.permissions.can_mark_order_unpaid) return;

appAlert(
'Orden cancelada o no pagada',
'La solicitud quedará cancelada y no sumará ingreso.',
[
{
text: 'Volver',
style: 'cancel',
},
{
text: 'Marcar no pagada',
style: 'destructive',
onPress: () => {
void runAction(
'mark-unpaid',
() => transitionOwnedCommercialRequest(requestId, {
action: 'cancel',
}),
'La solicitud quedó cancelada y no suma ingreso.',
);
},
},
],
);
}, [
formalContext?.permissions.can_mark_order_unpaid,
requestId,
runAction,
]);


const parseItemProposalQuantity = (
value: string,
): number | null => {
const normalizedValue = value.trim();

if (!normalizedValue) {
return null;
}

const parsedValue = Number(normalizedValue);

if (
!Number.isFinite(parsedValue)
|| !Number.isInteger(parsedValue)
|| parsedValue < 1
|| parsedValue > 999
) {
throw new Error(
'La cantidad debe ser un número entero entre 1 y 999.',
);
}

return parsedValue;
};

const resetItemProposalForm = useCallback(() => {
setExpandedItemProposalId(null);
setItemProposalQuantity('');
setItemProposalUnitPrice('');
setItemProposalLocalDate('');
setItemProposalLocalStartTime('');
setItemProposalLocalEndTime('');
setItemProposalTimezone('');
setIsItemProposalDatePickerVisible(false);
setIsItemProposalTimePickerVisible(false);
setPendingItemProposalDate('');
setItemProposalNote('');
}, []);

const todayIso = useMemo(() => {
const now = new Date();
const year = now.getFullYear();
const month = String(now.getMonth() + 1).padStart(2, '0');
const day = String(now.getDate()).padStart(2, '0');

return `${year}-${month}-${day}`;
}, []);

const itemProposalDateFieldLabel = useMemo(() => {
if (!itemProposalLocalDate) {
return 'Selecciona una fecha';
}

const [year, month, day] = itemProposalLocalDate.split('-').map(Number);
const value = new Date(year, month - 1, day);

return new Intl.DateTimeFormat('es-CO', {
day: 'numeric',
month: 'long',
weekday: 'long',
year: 'numeric',
}).format(value);
}, [itemProposalLocalDate]);

const itemProposalCalendarMonthLabel = useMemo(() => (
new Intl.DateTimeFormat('es-CO', {
month: 'long',
year: 'numeric',
}).format(itemProposalCalendarMonth)
), [itemProposalCalendarMonth]);

const itemProposalCalendarDays = useMemo(() => {
const year = itemProposalCalendarMonth.getFullYear();
const month = itemProposalCalendarMonth.getMonth();
const firstWeekday = new Date(year, month, 1).getDay();
const leadingEmptyDays = (firstWeekday + 6) % 7;
const totalDays = new Date(year, month + 1, 0).getDate();
const days: Array<number | null> = Array.from(
{ length: leadingEmptyDays },
() => null,
);

for (let day = 1; day <= totalDays; day += 1) {
days.push(day);
}

return days;
}, [itemProposalCalendarMonth]);

const itemProposalTimeOptions = useMemo(() => (
Array.from({ length: 48 }, (_, index) => {
const hour = String(Math.floor(index / 2)).padStart(2, '0');
const minute = index % 2 === 0 ? '00' : '30';

return `${hour}:${minute}`;
})
), []);

const openItemProposalDatePicker = useCallback(() => {
const initialDate = (
itemProposalLocalDate && itemProposalLocalDate >= todayIso
? itemProposalLocalDate
: todayIso
);
const [year, month] = initialDate.split('-').map(Number);

setPendingItemProposalDate(initialDate);
setItemProposalCalendarMonth(new Date(year, month - 1, 1));
setIsItemProposalDatePickerVisible(true);
}, [itemProposalLocalDate, todayIso]);

const selectItemProposalCalendarDate = useCallback((day: number) => {
const year = itemProposalCalendarMonth.getFullYear();
const month = String(
itemProposalCalendarMonth.getMonth() + 1,
).padStart(2, '0');

setPendingItemProposalDate(
`${year}-${month}-${String(day).padStart(2, '0')}`,
);
}, [itemProposalCalendarMonth]);

const confirmItemProposalDate = useCallback(() => {
if (
!pendingItemProposalDate
|| pendingItemProposalDate < todayIso
) {
return;
}

setItemProposalLocalDate(pendingItemProposalDate);
setIsItemProposalDatePickerVisible(false);
}, [pendingItemProposalDate, todayIso]);

const selectItemProposalTime = useCallback((value: string) => {
setItemProposalLocalStartTime(value);
setIsItemProposalTimePickerVisible(false);
}, []);

const handleOpenItemProposal = useCallback((
item: CommercialRequestDetail['items'][number],
) => {
const isFixedBooking = (
item.pricing_strategy === 'fixed'
&& item.offer_kind === 'service'
&& item.requires_booking
);

if (item.pricing_strategy === 'fixed' && !isFixedBooking) {
resetItemProposalForm();
return;
}

const originalTimezone = getOriginalBookingTerm(item, 'timezone')
|| formalContext?.business.timezone
|| 'America/Bogota';
const originalStart = getOriginalBookingTerm(
item,
'requested_starts_at',
);
const originalEnd = getOriginalBookingTerm(
item,
'requested_ends_at',
);
const localStart = getLocalDateAndTime(
originalStart,
originalTimezone,
);
const localEnd = getLocalDateAndTime(
originalEnd,
originalTimezone,
);

setActionError(null);
setExpandedItemProposalId(item.id);
setItemProposalQuantity(String(item.quantity));
setItemProposalUnitPrice(
item.pricing_strategy === 'free'
? '0'
: (
item.unit_price_amount === null
|| item.unit_price_amount === undefined
? ''
: formatCopInput(String(item.unit_price_amount))
),
);
setItemProposalLocalDate(localStart?.date || '');
setItemProposalLocalStartTime(localStart?.time || '');
setItemProposalLocalEndTime(localEnd?.time || '');
setItemProposalTimezone(originalTimezone);
setItemProposalNote('');
}, [formalContext?.business.timezone, resetItemProposalForm]);

const proposalPreview = (() => {
if (!requestDetail || !expandedItemProposalId) {
return null;
}

const item = requestDetail.items.find(
(candidate) => candidate.id === expandedItemProposalId,
);

if (!item) {
return null;
}

try {
const quantity = parseItemProposalQuantity(itemProposalQuantity);
const isFixedBooking = (
item.pricing_strategy === 'fixed'
&& item.offer_kind === 'service'
&& item.requires_booking
);
const unitPrice = isFixedBooking
? item.unit_price_amount
: (
item.pricing_strategy === 'free'
? 0
: parseProposalAmount(
itemProposalUnitPrice,
'El precio unitario',
)
);

if (
quantity === null
|| unitPrice === null
) {
return null;
}

const currentItemTotal = item.line_total_amount || 0;
const originalSubtotal = requestDetail.subtotal_amount || 0;
const subtotalAmount = (
originalSubtotal
- currentItemTotal
+ (quantity * unitPrice)
);
const deliveryFeeAmount = requestDetail.delivery_fee_amount || 0;

return {
subtotalAmount,
totalAmount: subtotalAmount + deliveryFeeAmount,
};
} catch {
return null;
}
})();

const handleCreateItemProposal = useCallback((
item: CommercialRequestDetail['items'][number],
) => {
if (
formalContext?.actor_role !== 'business_owner'
|| item.lifecycle_status !== 'pending_business'
) {
return;
}

const isFixedBooking = (
item.pricing_strategy === 'fixed'
&& item.offer_kind === 'service'
&& item.requires_booking
);

if (item.pricing_strategy === 'fixed' && !isFixedBooking) {
resetItemProposalForm();
return;
}

void runAction(
`item-proposal:${item.id}`,
async () => {
const quantity = parseItemProposalQuantity(
itemProposalQuantity,
);
const isService = item.offer_kind === 'service';
const unitPrice = isFixedBooking
? null
: (
item.pricing_strategy === 'free'
? 0
: parseProposalAmount(
itemProposalUnitPrice,
'El precio unitario',
)
);

if (
!isFixedBooking
&& item.pricing_strategy !== 'free'
&& unitPrice === null
) {
throw new Error(
'Ingresa el precio unitario propuesto en COP.',
);
}

if (
!isFixedBooking
&& item.pricing_strategy === 'fixed'
&& unitPrice !== item.unit_price_amount
) {
throw new Error(
'El precio de un producto fixed no se puede modificar.',
);
}

let startsAt: string | null = null;
let endsAt: string | null = null;

if (isService) {
if (
!itemProposalLocalDate.trim()
|| !itemProposalLocalStartTime.trim()
|| !itemProposalTimezone.trim()
) {
throw new Error(
'Para un servicio debes indicar fecha, hora de inicio y zona horaria.',
);
}

startsAt = toCommercialReservationStartsAtIso({
localDate: itemProposalLocalDate,
localTime: itemProposalLocalStartTime,
timezone: itemProposalTimezone,
});

if (
requestDetail?.request_type === 'booking_request'
&& item.requires_booking
) {
if (!item.duration_minutes || item.duration_minutes < 1) {
throw new Error(
'No fue posible identificar la duración de la reserva.',
);
}

endsAt = new Date(
new Date(startsAt).getTime()
+ (item.duration_minutes * 60 * 1000),
).toISOString();
} else if (itemProposalLocalEndTime.trim()) {
endsAt = toCommercialReservationStartsAtIso({
localDate: itemProposalLocalDate,
localTime: itemProposalLocalEndTime,
timezone: itemProposalTimezone,
});

if (
new Date(endsAt).getTime()
<= new Date(startsAt).getTime()
) {
throw new Error(
'La hora de fin debe ser posterior a la hora de inicio.',
);
}
}
}

return createCommercialItemProposal(
item.id,
{
proposed_quantity: quantity,
proposed_unit_price_amount: unitPrice,
requested_modality: item.modality,
proposed_starts_at: startsAt,
proposed_ends_at: endsAt,
timezone: isService
? itemProposalTimezone.trim()
: null,
note: itemProposalNote.trim() || null,
},
);
},
'La propuesta del ítem fue enviada al cliente.',
);
}, [
formalContext?.actor_role,
itemProposalLocalDate,
itemProposalLocalEndTime,
itemProposalLocalStartTime,
itemProposalNote,
itemProposalQuantity,
itemProposalTimezone,
itemProposalUnitPrice,
runAction,
]);

const confirmAcceptCustomerCounteroffer = useCallback((
    item: CommercialRequestDetail['items'][number],
    proposalId: string,
) => {
    appAlert(
        'Aceptar contraoferta',
        `¿Aceptar la contraoferta del cliente para ${item.title}?`,
        [
            {
                text: 'Cancelar',
                style: 'cancel',
            },
            {
                text: 'Aceptar propuesta',
                onPress: () => {
                    void runAction(
                        `accept-item-proposal:${proposalId}`,
                        () => acceptCommercialItemProposal(proposalId),
                        'La contraoferta fue aceptada y el ítem quedó aceptado.',
                    );
                },
            },
        ],
    );
}, [runAction]);

const confirmAcceptItem = useCallback((
item: CommercialRequestDetail['items'][number],
) => {
if (item.lifecycle_status !== 'pending_business') {
return;
}

appAlert(
'Aceptar ítem',
`¿Aceptar ${item.title} con las condiciones actuales?`,
[
{
text: 'Cancelar',
style: 'cancel',
},
{
text: 'Aceptar',
onPress: () => {
void runAction(
`close-item:accept:${item.id}`,
() => acceptCommercialFixedRequestItem(
item.id,
),
'El ítem fue aceptado.',
);
},
},
],
);
}, [runAction]);

const confirmCloseItem = useCallback((
item: CommercialRequestDetail['items'][number],
) => {
appAlert(
'Rechazar ítem',
'El ítem quedará rechazado y no podrá reabrirse en esta solicitud.',
[
{
text: 'Cancelar',
style: 'cancel',
},
{
text: 'Rechazar',
style: 'destructive',
onPress: () => {
void runAction(
`close-item:reject:${item.id}`,
() => closeCommercialRequestItem(
item.id,
{
action: 'reject',
reason_code: 'rejected_by_business',
},
),
'El ítem fue rechazado.',
);
},
},
],
);
}, [runAction]);

const confirmWithdrawItemProposal = useCallback((
proposalId: string,
) => {
appAlert(
'Retirar propuesta del ítem',
'La propuesta pendiente dejará de estar disponible para el cliente.',
[
{
text: 'Cancelar',
style: 'cancel',
},
{
text: 'Retirar propuesta',
style: 'destructive',
onPress: () => {
void runAction(
`withdraw-item-proposal:${proposalId}`,
() => withdrawCommercialItemProposal(proposalId, {}),
'La propuesta del ítem fue retirada.',
);
},
},
],
);
}, [runAction]);

const handleOpenPaymentProof = useCallback((
paymentProofId: string,
download = false,
) => {
void runAction(
`${download ? 'download' : 'open'}-proof:${paymentProofId}`,
async () => {
const access = await loadCommercialPaymentProofAccess(
paymentProofId,
{ download },
);

setExpandedProofId(paymentProofId);
setProofAccessName(access.file.display_name);

if (!download) {
await WebBrowser.openBrowserAsync(access.url);
return access;
}

if (!FileSystem.cacheDirectory) {
throw new Error('No fue posible preparar la descarga del comprobante.');
}

const safeName = (
access.file.display_name
.replace(/[^a-zA-Z0-9._-]/g, '_')
|| 'comprobante.pdf'
);
const localUri = `${FileSystem.cacheDirectory}${safeName}`;
const downloadResult = await FileSystem.downloadAsync(
access.url,
localUri,
);

if (!downloadResult?.uri) {
throw new Error('No fue posible descargar el comprobante.');
}

if (!(await Sharing.isAvailableAsync())) {
await WebBrowser.openBrowserAsync(access.url);
return access;
}

const proofMimeType = access.file.mime_type || 'application/pdf';
await Sharing.shareAsync(downloadResult.uri, {
dialogTitle: 'Guardar o compartir comprobante',
mimeType: proofMimeType,
UTI: proofMimeType.startsWith('image/')
? 'public.image'
: 'com.adobe.pdf',
});

return access;
},
download
? 'El comprobante está listo para guardar o compartir.'
: 'El comprobante se abrió en un visor seguro.',
);
}, [runAction]);

const confirmReviewPaymentProof = useCallback((
paymentProofId: string,
decision: 'confirmed' | 'rejected',
isFinalAttempt = false,
) => {
const isRejected = decision === 'rejected';
const normalizedReason = proofRejectionReason.trim();

if (isRejected && !normalizedReason) {
setActionError({
title: 'Motivo obligatorio',
message: (
'Indica el motivo del rechazo antes de rechazar '
+ 'un comprobante.'
),
retryable: false,
});
return;
}

appAlert(
isRejected ? 'Rechazar comprobante' : 'Aprobar comprobante',
isRejected
? (
isFinalAttempt
? (
'Este es el tercer y último intento. Si rechazas el '
+ 'comprobante, la solicitud será cancelada y se '
+ 'liberarán los holds correspondientes.'
)
: (
'El cliente podrá reemplazar el comprobante si aún '
+ 'tiene intentos disponibles.'
)
)
: (
'Confirma que el pago fue verificado. Los ítems '
+ 'aceptados avanzarán a confirmados.'
),
[
{
text: 'Cancelar',
style: 'cancel',
},
{
text: isRejected ? 'Rechazar' : 'Aprobar',
style: isRejected ? 'destructive' : 'default',
onPress: () => {
void runAction(
`review-proof:${decision}:${paymentProofId}`,
() => reviewOwnedCommercialPaymentProof(
paymentProofId,
isRejected
? {
decision,
rejection_reason: normalizedReason,
}
: {
decision,
},
),
isRejected
? (
'El comprobante fue rechazado. Si se agotaron los '
+ 'tres intentos, la solicitud fue cancelada y se '
+ 'liberaron los holds correspondientes.'
)
: 'El comprobante fue aprobado y la solicitud fue confirmada.',
);
},
},
],
);
}, [
proofRejectionReason,
runAction,
]);

const paymentProofs = formalContext?.payment_proofs || [];
const paymentAttempts = formalContext?.payment_attempts || {
attempts_used: paymentProofs.length,
attempts_remaining: Math.max(3 - paymentProofs.length, 0),
max_attempts: 3,
active_submitted_proof_id: (
paymentProofs.find((proof) => proof.status === 'submitted')?.id
|| null
),
can_submit_payment_proof: false,
can_replace_payment_proof: false,
is_exhausted: paymentProofs.length >= 3,
cancelled_after_max_attempts: (
requestDetail?.status === 'cancelled'
&& paymentProofs.length >= 3
),
};

const getPaymentProofAttemptNumber = (
proof: CommercialRequestDetailContext['payment_proofs'][number],
): number => {
const index = paymentProofs.findIndex(
(candidate) => candidate.id === proof.id,
);

return proof.attempt_number || (
index >= 0 ? index + 1 : 1
);
};

const getOperationalTransitions = (
item: CommercialRequestDetail['items'][number],
): Array<{ label: string; nextStatus: string }> => {
const currentStatus = String(item.lifecycle_status || '');

if (item.offer_kind === 'product') {
if (currentStatus === 'confirmed') {
return [{ label: 'Marcar preparando', nextStatus: 'preparing' }];
}

if (currentStatus === 'preparing') {
return [
{ label: 'Listo para recoger', nextStatus: 'ready_for_pickup' },
{ label: 'Marcar enviado', nextStatus: 'shipped' },
];
}

if (currentStatus === 'ready_for_pickup') {
return [
{ label: 'Marcar entregado', nextStatus: 'delivered' },
{ label: 'Marcar completado', nextStatus: 'completed' },
];
}

if (currentStatus === 'shipped') {
return [{ label: 'Marcar entregado', nextStatus: 'delivered' }];
}

if (currentStatus === 'delivered') {
return [{ label: 'Marcar completado', nextStatus: 'completed' }];
}

return [];
}

if (currentStatus === 'confirmed') {
return [
{ label: 'Iniciar servicio', nextStatus: 'in_progress' },
{ label: 'Marcar no asistió', nextStatus: 'no_show' },
{ label: 'Cancelar servicio', nextStatus: 'cancelled' },
];
}

if (currentStatus === 'in_progress') {
return [{ label: 'Completar servicio', nextStatus: 'completed' }];
}

return [];
};

const confirmOperationalTransition = useCallback((
item: CommercialRequestDetail['items'][number],
nextStatus: string,
label: string,
) => {
appAlert(
label,
`Confirma el cambio operativo del ítem "${item.title}".`,
[
{
text: 'Cancelar',
style: 'cancel',
},
{
text: 'Confirmar',
onPress: () => {
void runAction(
`operational:${item.id}:${nextStatus}`,
() => updateCommercialItemOperationalStatus(
item.id,
{
next_status: nextStatus as (
| 'preparing'
| 'ready_for_pickup'
| 'shipped'
| 'delivered'
| 'in_progress'
| 'completed'
| 'no_show'
| 'cancelled'
),
},
),
'El estado operativo del ítem fue actualizado.',
);
},
},
],
);
}, [runAction]);

const confirmWithdrawProposal = useCallback((
proposalId: string,
) => {
appAlert(
'Retirar propuesta',
'La propuesta dejará de estar disponible para el cliente.',
[
{
text: 'Cancelar',
style: 'cancel',
},
{
text: 'Retirar',
style: 'destructive',
onPress: () => {
void runAction(
`withdraw:${proposalId}`,
() => withdrawCommercialProposal(proposalId, {}),
'La propuesta fue retirada.',
);
},
},
],
);
}, [runAction]);

if (loading) {
return (
<ScreenSafeArea style={styles.safeArea}>
<View style={styles.centered}>
<ActivityIndicator color="#7427D5" size="large" />
<Text style={styles.centeredText}>
Cargando solicitud del negocio...
</Text>
</View>
</ScreenSafeArea>
);
}

if (error || !requestDetail) {
return (
<ScreenSafeArea style={styles.safeArea}>
<View style={styles.centered}>
<ClipboardList color="#7427D5" size={36} />
<Text style={styles.errorTitle}>
{error?.title || 'Solicitud no disponible'}
</Text>
<Text style={styles.errorText}>
{error?.message || 'No fue posible cargar esta solicitud.'}
</Text>
{error?.retryable ? (
<TouchableOpacity
accessibilityLabel="Reintentar cargar solicitud"
accessibilityRole="button"
onPress={() => {
void loadRequest();
}}
style={styles.primaryButton}
>
<Text style={styles.primaryButtonText}>
Reintentar
</Text>
</TouchableOpacity>
) : null}
<TouchableOpacity
accessibilityLabel="Volver a solicitudes"
accessibilityRole="button"
onPress={handleBack}
style={styles.secondaryButton}
>
<Text style={styles.secondaryButtonText}>
Volver
</Text>
</TouchableOpacity>
</View>
</ScreenSafeArea>
);
}

return (
<ScreenSafeArea style={styles.safeArea}>
<ScrollView
contentContainerStyle={styles.content}
refreshControl={
<RefreshControl
colors={['#7427D5']}
onRefresh={handleRefresh}
refreshing={refreshing}
tintColor="#7427D5"
/>
}
>
<View style={styles.header}>
<TouchableOpacity
accessibilityLabel="Volver a solicitudes del negocio"
accessibilityRole="button"
onPress={handleBack}
style={styles.backButton}
>
<ArrowLeft color="#38294E" size={22} />
</TouchableOpacity>

<View style={styles.headerText}>
<Text style={styles.eyebrow}>
Solicitud recibida
</Text>
<Text style={styles.title}>
{requestDetail.code}
</Text>
</View>
</View>

<View style={styles.statusCard}>
<Text style={styles.statusLabel}>
Estado actual
</Text>
<Text style={styles.statusValue}>
{statusLabel(requestDetail.status)}
</Text>
</View>

{formalContext?.reservation ? (() => {
const reservationPresentation = presentCommercialReservation(
formalContext.reservation,
);

return (
<View style={styles.reservationCard}>
<Text style={styles.reservationTitle}>
Reserva
</Text>
<Text style={styles.reservationStatus}>
{reservationPresentation.statusLabel}
</Text>
<Text style={styles.reservationRow}>
Inicio: {reservationPresentation.startsAtLabel}
</Text>
<Text style={styles.reservationRow}>
Fin: {reservationPresentation.endsAtLabel}
</Text>
{reservationPresentation.holdExpiresAtLabel ? (
<Text style={styles.reservationRow}>
El hold vence: {reservationPresentation.holdExpiresAtLabel}
</Text>
) : null}
{reservationPresentation.isHoldActive
&& reservationPresentation.holdRemainingSeconds !== null ? (
<Text style={styles.holdCountdown}>
Hold activo: {Math.ceil(
reservationPresentation.holdRemainingSeconds / 60,
)} min restantes
</Text>
) : null}
{reservationPresentation.pendingNotice ? (
<Text style={styles.reservationNotice}>
{reservationPresentation.pendingNotice}
</Text>
) : null}
</View>
);
})() : null}

<View style={styles.section}>
<Text style={styles.sectionTitle}>
Resumen
</Text>
<Text style={styles.row}>
Modalidad: {modalityLabel(requestDetail.requested_modality)}
</Text>
{requestDetail.delivery_address ? (
<Text style={styles.row}>
Dirección de entrega: {requestDetail.delivery_address}
</Text>
) : null}
{requestDetail.delivery_reference ? (
<Text style={styles.row}>
Referencia: {requestDetail.delivery_reference}
</Text>
) : null}
</View>

<View style={styles.section}>
<Text style={styles.sectionTitle}>
{getCommercialRequestItemsTitle(requestDetail.request_type)}
</Text>
{requestDetail.items.map((item) => {
const lineComment = getCommercialRequestLineComment(item);
const isService = item.offer_kind === 'service';
const stockLabel = getCommercialRequestItemStockLabel(item);
const finalPriceLabel = getCommercialRequestItemFinalPriceLabel(
item,
formatCop,
);
const itemProposals = (timeline?.proposals ?? []).filter(
(proposal) => proposal.commerce_request_item_id === item.id,
) || [];
const isNegotiableUndefinedPriceProduct = (
item.offer_kind === 'product'
&& (
item.pricing_strategy === 'starting_at'
|| item.pricing_strategy === 'to_be_confirmed'
)
);
const pendingCustomerCounteroffer = itemProposals.find(
(proposal) => (
proposal.status === 'pending'
&& proposal.proposed_by_profile_id === requestDetail.client_id
),
);
const canAcceptCustomerCounteroffer = (
isNegotiableUndefinedPriceProduct
&& item.lifecycle_status === 'pending_business'
&& Boolean(pendingCustomerCounteroffer)
);
const showItemProposalHistory = (
isMixedRequest
|| isNegotiableUndefinedPriceProduct
);
const itemReservations = (
formalContext?.reservations || []
).filter(
(reservation) => (
reservation.commerce_request_item_id === item.id
),
);

return (
<View key={item.id} style={styles.itemCard}>
<View style={styles.itemHeader}>
{isService ? (
<Wrench color="#7427D5" size={18} />
) : (
<Package color="#7427D5" size={18} />
)}
<Text style={styles.itemTitle}>
{item.title}
</Text>
</View>
<Text style={styles.itemMeta}>
{getCommercialRequestItemLabel(item)}
</Text>
{isMixedRequest ? (
<Text style={styles.itemStatus}>
{getCommercialRequestItemLifecycleLabel(
item.lifecycle_status,
)}
</Text>
) : null}
<Text style={styles.itemMeta}>
Cantidad solicitada: {item.quantity}
</Text>
<Text style={styles.itemMeta}>
{getCommercialRequestItemPriceLabel(item, formatCop)}
</Text>
{stockLabel ? (
<Text style={styles.itemMeta}>
{stockLabel}
</Text>
) : null}
{item.final_quantity !== null
&& item.final_quantity !== undefined ? (
<Text style={styles.itemMeta}>
Cantidad acordada: {item.final_quantity}
</Text>
) : null}
{finalPriceLabel ? (
<Text style={styles.itemFinalPrice}>
{finalPriceLabel}
</Text>
) : null}
{item.final_modality ? (
<Text style={styles.itemMeta}>
Modalidad acordada: {modalityLabel(item.final_modality)}
</Text>
) : null}
{item.final_starts_at ? (
<Text style={styles.itemMeta}>
Inicio acordado: {formatTimelineDate(item.final_starts_at)}
</Text>
) : null}
{item.final_ends_at ? (
<Text style={styles.itemMeta}>
Fin acordado: {formatTimelineDate(item.final_ends_at)}
</Text>
) : null}
{item.close_reason ? (
<Text style={styles.itemCloseReason}>
Resultado: {item.close_reason}
</Text>
) : null}
{requestDetail.request_type === 'booking_request'
&& item.offer_kind === 'service'
&& item.requires_booking ? (
<View style={styles.lineCommentBox}>
<Text style={styles.lineCommentLabel}>
Fecha y hora solicitadas por el cliente
</Text>
{getOriginalBookingTerm(item, 'requested_starts_at') ? (
<Text style={styles.lineCommentText}>
Inicio: {formatTimelineDate(
getOriginalBookingTerm(item, 'requested_starts_at') || '',
)}
</Text>
) : (
<Text style={styles.lineCommentText}>
Inicio: No disponible
</Text>
)}
{getOriginalBookingTerm(item, 'requested_ends_at') ? (
<Text style={styles.lineCommentText}>
Fin: {formatTimelineDate(
getOriginalBookingTerm(item, 'requested_ends_at') || '',
)}
</Text>
) : null}
{getOriginalBookingTerm(item, 'timezone') ? (
<Text style={styles.lineCommentText}>
Zona horaria: {getOriginalBookingTerm(item, 'timezone')}
</Text>
) : null}
</View>
) : null}
{lineComment ? (
<View style={styles.lineCommentBox}>
<Text style={styles.lineCommentLabel}>
Comentario del cliente
</Text>
<Text style={styles.lineCommentText}>
{lineComment}
</Text>
</View>
) : null}
{item.customer_note ? (
<View style={styles.lineCommentBox}>
<Text style={styles.lineCommentLabel}>
Nota específica del cliente
</Text>
<Text style={styles.lineCommentText}>
{item.customer_note}
</Text>
</View>
) : null}
{formalContext?.actor_role === 'business_owner'
&& item.lifecycle_status === 'pending_business' ? (
<View style={styles.itemActions}>
{item.pricing_strategy === 'fixed' ? (
<>
<TouchableOpacity
accessibilityLabel={`Aceptar ${item.title}`}
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={() => confirmAcceptItem(item)}
style={[
styles.itemActionPrimary,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.itemActionPrimaryText}>
{pendingAction === `close-item:accept:${item.id}`
? 'Aceptando...'
: 'Aceptar ítem'}
</Text>
</TouchableOpacity>
{requestDetail.request_type === 'booking_request'
&& item.offer_kind === 'service'
&& item.requires_booking ? (
<TouchableOpacity
accessibilityLabel={`Negociar ${item.title}`}
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={() => handleOpenItemProposal(item)}
style={[
styles.itemActionSecondary,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.itemActionSecondaryText}>
Negociar
</Text>
</TouchableOpacity>
) : null}
</>
) : canAcceptCustomerCounteroffer
&& pendingCustomerCounteroffer ? (
<>
<TouchableOpacity
accessibilityLabel={`Aceptar contraoferta para ${item.title}`}
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={() => confirmAcceptCustomerCounteroffer(
item,
pendingCustomerCounteroffer.id,
)}
style={[
styles.itemActionPrimary,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.itemActionPrimaryText}>
{pendingAction === `accept-item-proposal:${pendingCustomerCounteroffer.id}`
? 'Aceptando...'
: 'Aceptar propuesta'}
</Text>
</TouchableOpacity>
<TouchableOpacity
accessibilityLabel={`Crear contraoferta para ${item.title}`}
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={() => handleOpenItemProposal(item)}
style={[
styles.itemActionSecondary,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.itemActionSecondaryText}>
Crear contraoferta
</Text>
</TouchableOpacity>
</>
) : (
<TouchableOpacity
accessibilityLabel={`Crear propuesta para ${item.title}`}
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={() => handleOpenItemProposal(item)}
style={[
styles.itemActionPrimary,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.itemActionPrimaryText}>
Crear propuesta
</Text>
</TouchableOpacity>
)}

<TouchableOpacity
accessibilityLabel={`Rechazar ${item.title}`}
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={() => confirmCloseItem(item)}
style={[
styles.itemActionDanger,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.itemActionDangerText}>
Rechazar ítem
</Text>
</TouchableOpacity>

</View>
) : null}

{formalContext?.actor_role === 'business_owner'
&& (
item.pricing_strategy !== 'fixed'
|| (item.offer_kind === 'service' && item.requires_booking)
)
&& expandedItemProposalId === item.id ? (
<View style={styles.itemProposalForm}>
<Text style={styles.itemHistoryTitle}>
Propuesta para este ítem
</Text>
<TextInput
accessibilityLabel={`Cantidad propuesta para ${item.title}`}
keyboardType="numeric"
onChangeText={setItemProposalQuantity}
placeholder="Cantidad"
placeholderTextColor="#9B90AA"
style={styles.input}
value={itemProposalQuantity}
/>
{item.pricing_strategy !== 'fixed' ? (
<TextInput
accessibilityLabel={`Precio unitario propuesto para ${item.title}`}
keyboardType="numeric"
onChangeText={(value) => {
setItemProposalUnitPrice(formatCopInput(value));
}}
placeholder="Precio unitario COP"
placeholderTextColor="#9B90AA"
style={styles.input}
value={itemProposalUnitPrice}
/>
) : (
<Text style={styles.itemMeta}>
Precio fijo conservado: {formatCop(item.unit_price_amount)}
</Text>
)}
{isService ? (
requestDetail.request_type === 'booking_request'
&& item.requires_booking ? (
<>
<Text style={styles.pickerFieldLabel}>Fecha</Text>
<TouchableOpacity
accessibilityLabel={`Seleccionar fecha propuesta para ${item.title}`}
accessibilityRole="button"
activeOpacity={0.82}
onPress={openItemProposalDatePicker}
style={styles.pickerField}
>
<CalendarClock color="#7427D5" size={20} />
<Text
style={[
styles.pickerFieldText,
!itemProposalLocalDate
? styles.pickerPlaceholderText
: null,
]}
>
{itemProposalDateFieldLabel}
</Text>
<ChevronRight color="#79688C" size={20} />
</TouchableOpacity>

<Text style={styles.pickerFieldLabel}>Hora de inicio</Text>
<TouchableOpacity
accessibilityLabel={`Seleccionar hora de inicio propuesta para ${item.title}`}
accessibilityRole="button"
activeOpacity={0.82}
onPress={() => setIsItemProposalTimePickerVisible(true)}
style={styles.pickerField}
>
<Clock3 color="#7427D5" size={20} />
<Text
style={[
styles.pickerFieldText,
!itemProposalLocalStartTime
? styles.pickerPlaceholderText
: null,
]}
>
{itemProposalLocalStartTime || 'Selecciona una hora'}
</Text>
<ChevronRight color="#79688C" size={20} />
</TouchableOpacity>

<Text style={styles.itemMeta}>
Zona horaria del negocio: {itemProposalTimezone}
</Text>

{itemProposalLocalDate
&& itemProposalLocalStartTime
&& itemProposalTimezone ? (
<Text style={styles.inputHint}>
Vista previa: {formatCommercialReservationDateTime(
toCommercialReservationStartsAtIso({
localDate: itemProposalLocalDate,
localTime: itemProposalLocalStartTime,
timezone: itemProposalTimezone,
}),
itemProposalTimezone,
)}
</Text>
) : null}
</>
) : (
<>
<TextInput
accessibilityLabel={`Fecha propuesta para ${item.title}`}
autoCapitalize="none"
keyboardType="numbers-and-punctuation"
onChangeText={setItemProposalLocalDate}
placeholder="Fecha: AAAA-MM-DD"
placeholderTextColor="#9B90AA"
style={styles.input}
value={itemProposalLocalDate}
/>
<TextInput
accessibilityLabel={`Hora de inicio propuesta para ${item.title}`}
autoCapitalize="none"
keyboardType="numbers-and-punctuation"
onChangeText={setItemProposalLocalStartTime}
placeholder="Inicio: HH:MM"
placeholderTextColor="#9B90AA"
style={styles.input}
value={itemProposalLocalStartTime}
/>
<TextInput
accessibilityLabel={`Hora de fin propuesta para ${item.title}`}
autoCapitalize="none"
keyboardType="numbers-and-punctuation"
onChangeText={setItemProposalLocalEndTime}
placeholder="Fin opcional: HH:MM"
placeholderTextColor="#9B90AA"
style={styles.input}
value={itemProposalLocalEndTime}
/>
<TextInput
accessibilityLabel={`Zona horaria propuesta para ${item.title}`}
autoCapitalize="none"
onChangeText={setItemProposalTimezone}
placeholder="Zona horaria IANA"
placeholderTextColor="#9B90AA"
style={styles.input}
value={itemProposalTimezone}
/>
</>
)
) : null}
<TextInput
accessibilityLabel={`Comentario de propuesta para ${item.title}`}
multiline
onChangeText={setItemProposalNote}
placeholder="Comentario opcional"
placeholderTextColor="#9B90AA"
style={[styles.input, styles.multilineInput]}
textAlignVertical="top"
value={itemProposalNote}
/>
<View style={styles.itemActionRow}>
<TouchableOpacity
accessibilityLabel={`Enviar propuesta para ${item.title}`}
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={() => handleCreateItemProposal(item)}
style={[
styles.itemActionPrimary,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.itemActionPrimaryText}>
{pendingAction === `item-proposal:${item.id}`
? 'Enviando...'
: 'Enviar propuesta'}
</Text>
</TouchableOpacity>
<TouchableOpacity
accessibilityLabel={`Cancelar propuesta para ${item.title}`}
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={resetItemProposalForm}
style={[
styles.itemActionSecondary,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.itemActionSecondaryText}>
Cancelar
</Text>
</TouchableOpacity>
</View>
</View>
) : null}

{showItemProposalHistory && itemProposals.length > 0 ? (
<View style={styles.itemHistory}>
<Text style={styles.itemHistoryTitle}>
Propuestas de este ítem
</Text>
{itemProposals.map((proposal) => (
<View key={proposal.id} style={styles.itemHistoryCard}>
<Text style={styles.itemHistoryText}>
Propuesta #{proposal.version_number} · {proposalStatusLabel(
proposal.status,
)}
</Text>
{proposal.proposed_quantity !== null
&& proposal.proposed_quantity !== undefined ? (
<Text style={styles.itemHistoryText}>
Cantidad propuesta: {proposal.proposed_quantity}
</Text>
) : null}
{proposal.proposed_unit_price_amount !== null
&& proposal.proposed_unit_price_amount !== undefined ? (
<Text style={styles.itemHistoryText}>
Valor unitario: {formatCop(
proposal.proposed_unit_price_amount,
)}
</Text>
) : null}
{proposal.proposed_line_total_amount !== null
&& proposal.proposed_line_total_amount !== undefined ? (
<Text style={styles.itemHistoryText}>
Total propuesto: {formatCop(
proposal.proposed_line_total_amount,
)}
</Text>
) : null}
{proposal.proposed_starts_at ? (
<Text style={styles.itemHistoryText}>
Inicio: {formatTimelineDate(proposal.proposed_starts_at)}
</Text>
) : null}
{proposal.proposed_ends_at ? (
<Text style={styles.itemHistoryText}>
Fin: {formatTimelineDate(proposal.proposed_ends_at)}
</Text>
) : null}
{proposal.requested_modality ? (
<Text style={styles.itemHistoryText}>
Modalidad: {modalityLabel(
proposal.requested_modality,
)}
</Text>
) : null}
{proposal.note ? (
<Text style={styles.itemHistoryText}>
{proposal.note}
</Text>
) : null}
{formalContext?.actor_role === 'business_owner'
&& proposal.status === 'pending'
&& proposal.proposed_by_profile_id
=== requestDetail.client_id ? null : null}
{formalContext?.actor_role === 'business_owner'
&& proposal.status === 'pending'
&& proposal.proposed_by_profile_id !== requestDetail.client_id ? (
<TouchableOpacity
accessibilityLabel={`Retirar propuesta ${proposal.version_number} de ${item.title}`}
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={() => confirmWithdrawItemProposal(proposal.id)}
style={[
styles.withdrawButton,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.withdrawButtonText}>
{pendingAction === `withdraw-item-proposal:${proposal.id}`
? 'Retirando...'
: 'Retirar propuesta'}
</Text>
</TouchableOpacity>
) : null}
</View>
))}
</View>
) : null}
{isMixedRequest
&& formalContext?.actor_role === 'business_owner'
&& getOperationalTransitions(item).length > 0 ? (
<View style={styles.itemActions}>
<Text style={styles.itemHistoryTitle}>
Estado operativo
</Text>
{getOperationalTransitions(item).map((transition) => (
<TouchableOpacity
key={transition.nextStatus}
accessibilityLabel={`${transition.label}: ${item.title}`}
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={() => confirmOperationalTransition(
item,
transition.nextStatus,
transition.label,
)}
style={[
styles.itemActionSecondary,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.itemActionSecondaryText}>
{transition.label}
</Text>
</TouchableOpacity>
))}
</View>
) : null}

{isMixedRequest && itemReservations.length > 0 ? (
<View style={styles.itemHistory}>
<Text style={styles.itemHistoryTitle}>
Reservas vinculadas
</Text>
{itemReservations.map((reservation) => {
const presentation = presentCommercialReservation(reservation);

return (
<View key={reservation.id} style={styles.itemHistoryCard}>
<Text style={styles.itemHistoryText}>
{presentation.statusLabel}
</Text>
<Text style={styles.itemHistoryText}>
Inicio: {presentation.startsAtLabel}
</Text>
<Text style={styles.itemHistoryText}>
Fin: {presentation.endsAtLabel}
</Text>
{presentation.holdExpiresAtLabel ? (
<Text style={styles.itemHistoryText}>
Hold vence: {presentation.holdExpiresAtLabel}
</Text>
) : null}
</View>
);
})}
</View>
) : null}
</View>
);
})}
</View>

{(() => {
const totalState = getCommercialRequestTotalState(requestDetail);

const pendingItemProposals = new Map(
timeline?.proposals
.filter(
(proposal) => (
proposal.status === 'pending'
&& proposal.commerce_request_item_id
),
)
.map((proposal) => [
proposal.commerce_request_item_id,
proposal,
]) || [],
);

const hasPendingItemProposal = pendingItemProposals.size > 0;

const pendingProposalSubtotalAmount = requestDetail.items.reduce(
(subtotal, item) => {
const pendingProposal = pendingItemProposals.get(item.id);
const displayedLineTotalAmount = (
pendingProposal?.proposed_line_total_amount
?? item.line_total_amount
?? 0
);

return subtotal + displayedLineTotalAmount;
},
0,
);

const displayedSubtotalAmount = (
proposalPreview?.subtotalAmount
?? (
hasPendingItemProposal
? pendingProposalSubtotalAmount
: requestDetail.subtotal_amount
)
);

const displayedTotalAmount = (
proposalPreview?.totalAmount
?? (
hasPendingItemProposal
? pendingProposalSubtotalAmount
+ (requestDetail.delivery_fee_amount || 0)
: requestDetail.total_amount
)
);

const isProposalTotalDisplayed = (
proposalPreview !== null
|| hasPendingItemProposal
);

return (
<View style={styles.totalCard}>
<Text style={styles.totalRow}>
{isProposalTotalDisplayed
? 'Subtotal propuesto'
: 'Subtotal'}: {formatCop(displayedSubtotalAmount)}
</Text>
<Text style={styles.totalRow}>
Domicilio: {formatCop(requestDetail.delivery_fee_amount)}
</Text>
<Text style={styles.totalValue}>
{isProposalTotalDisplayed
? 'Total propuesto'
: getCommercialRequestTotalLabel(totalState)}: {formatCop(
displayedTotalAmount,
)}
</Text>
{hasPendingItemProposal ? (
<Text style={styles.itemStatus}>
Propuesta enviada. Esperando respuesta del cliente.
</Text>
) : null}
</View>
);
})()}

{!isMixedRequest
&& formalContext?.permissions.can_create_reservation_hold ? (
<View style={styles.section}>
<Text style={styles.sectionTitle}>
Crear hold temporal
</Text>
<Text style={styles.row}>
Retiene una fecha de forma temporal. No confirma la reserva ni el servicio.
</Text>
<TextInput
accessibilityLabel="Fecha de inicio del hold"
autoCapitalize="none"
keyboardType="numbers-and-punctuation"
onChangeText={setHoldLocalDate}
placeholder="Fecha: AAAA-MM-DD"
placeholderTextColor="#9B90AA"
style={styles.input}
value={holdLocalDate}
/>
<TextInput
accessibilityLabel="Hora de inicio del hold"
autoCapitalize="none"
keyboardType="numbers-and-punctuation"
onChangeText={setHoldLocalTime}
placeholder="Hora: HH:MM"
placeholderTextColor="#9B90AA"
style={styles.input}
value={holdLocalTime}
/>
<TextInput
accessibilityLabel="Zona horaria del hold"
autoCapitalize="none"
onChangeText={setHoldTimezone}
placeholder="Zona horaria IANA"
placeholderTextColor="#9B90AA"
style={styles.input}
value={holdTimezone}
/>
<TouchableOpacity
accessibilityLabel="Crear hold temporal"
accessibilityRole="button"
disabled={
pendingAction !== null
|| !holdLocalDate.trim()
|| !holdLocalTime.trim()
|| !holdTimezone.trim()
}
onPress={handleCreateReservationHold}
style={[
styles.holdButton,
pendingAction !== null
|| !holdLocalDate.trim()
|| !holdLocalTime.trim()
|| !holdTimezone.trim()
? styles.disabledButton
: null,
]}
>
<Text style={styles.holdButtonText}>
{pendingAction === 'create-hold'
? 'Creando hold...'
: 'Crear hold temporal'}
</Text>
</TouchableOpacity>
</View>
) : null}

{formalContext?.actor_role === 'business_owner' ? (
<View style={styles.section}>
<Text style={styles.sectionTitle}>
Pago y comprobantes
</Text>
<Text style={styles.row}>
Intentos: {paymentAttempts.attempts_used}/{
paymentAttempts.max_attempts
}
</Text>
<Text style={styles.row}>
Intentos disponibles: {
paymentAttempts.attempts_remaining
}
</Text>
{paymentAttempts.cancelled_after_max_attempts ? (
<Text style={styles.itemHistoryText}>
La solicitud fue cancelada porque se rechazó el último comprobante.
</Text>
) : null}
{paymentProofs.length === 0 ? (
<Text style={styles.row}>
Aún no hay comprobantes enviados por el cliente.
</Text>
) : (
<View style={styles.itemHistory}>
{paymentProofs.map((proof) => {
const attemptNumber = getPaymentProofAttemptNumber(proof);
const maxAttempts = proof.max_attempts || paymentAttempts.max_attempts;
const isFinalAttempt = proof.is_final_attempt || (
attemptNumber >= maxAttempts
);

return (
<View key={proof.id} style={styles.itemHistoryCard}>
<Text style={styles.itemHistoryText}>
Comprobante: {proof.status}
</Text>
<Text style={styles.itemHistoryText}>
Intento {attemptNumber}/{maxAttempts}
</Text>
{proof.payment_reference ? (
<Text style={styles.itemHistoryText}>
Referencia: {proof.payment_reference}
</Text>
) : null}
{proof.note ? (
<Text style={styles.itemHistoryText}>
Nota: {proof.note}
</Text>
) : null}
{proof.rejection_reason ? (
<Text style={styles.itemHistoryText}>
Motivo de rechazo: {proof.rejection_reason}
</Text>
) : null}
<View style={styles.itemActionRow}>
<TouchableOpacity
accessibilityLabel="Ver comprobante de pago"
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={() => handleOpenPaymentProof(proof.id)}
style={[
styles.itemActionSecondary,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.itemActionSecondaryText}>
{pendingAction === `open-proof:${proof.id}`
? 'Abriendo comprobante...'
: 'Ver comprobante'}
</Text>
</TouchableOpacity>
<TouchableOpacity
accessibilityLabel="Descargar comprobante de pago"
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={() => handleOpenPaymentProof(proof.id, true)}
style={[
styles.itemActionSecondary,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.itemActionSecondaryText}>
{pendingAction === `download-proof:${proof.id}`
? 'Preparando descarga...'
: 'Descargar'}
</Text>
</TouchableOpacity>
</View>
{expandedProofId === proof.id && proofAccessName ? (
<Text style={styles.proofAccessHint}>
Archivo disponible: {proofAccessName}
</Text>
) : null}
{proof.status === 'submitted' ? (
<>
<TextInput
accessibilityLabel="Motivo para rechazar comprobante"
multiline
onChangeText={setProofRejectionReason}
placeholder="Motivo obligatorio si rechazas"
placeholderTextColor="#9B90AA"
style={[styles.input, styles.multilineInput]}
textAlignVertical="top"
value={proofRejectionReason}
/>
<View style={styles.itemActionRow}>
<TouchableOpacity
accessibilityLabel="Rechazar comprobante"
accessibilityRole="button"
disabled={
pendingAction !== null
|| !proofRejectionReason.trim()
}
onPress={() => confirmReviewPaymentProof(
proof.id,
'rejected',
isFinalAttempt,
)}
style={[
styles.itemActionDanger,
pendingAction !== null
|| !proofRejectionReason.trim()
? styles.disabledButton
: null,
]}
>
<Text style={styles.itemActionDangerText}>
Rechazar
</Text>
</TouchableOpacity>
</View>
</>
) : null}
</View>
);
})}
</View>
)}
</View>
) : null}

{actionError ? (
<View style={styles.actionErrorCard}>
<Text style={styles.actionErrorTitle}>
{actionError.title}
</Text>
<Text style={styles.actionErrorText}>
{actionError.message}
</Text>
</View>
) : null}

{formalContext?.permissions.can_confirm_payment
|| formalContext?.permissions.can_mark_order_unpaid ? (
<View style={styles.section}>
<Text style={styles.sectionTitle}>
Pago recibido
</Text>
<Text style={styles.row}>
{formalContext.permissions.can_confirm_payment
? 'Confirma el pago solo cuando ya hayas recibido el dinero. Si no llegó, marca la orden como no pagada.'
: 'Confirmar pago recibido se habilita al llegar la fecha y hora del servicio. Puedes cancelar la orden antes si no se va a realizar.'}
</Text>
{!formalContext.permissions.can_confirm_payment
&& formalContext.permissions.payment_confirmation_available_at ? (
<Text style={styles.row}>
Se habilita el {formatPaymentConfirmationMoment(
formalContext.permissions.payment_confirmation_available_at,
)}.
</Text>
) : null}
<TouchableOpacity
accessibilityLabel="Confirmar pago recibido"
accessibilityRole="button"
accessibilityState={{
disabled: pendingAction !== null
|| !formalContext.permissions.can_confirm_payment,
}}
disabled={
pendingAction !== null
|| !formalContext.permissions.can_confirm_payment
}
onPress={confirmPaymentReceived}
style={[
styles.primaryButton,
pendingAction !== null
|| !formalContext.permissions.can_confirm_payment
? styles.disabledButton
: null,
]}
>
<Text style={styles.primaryButtonText}>
{pendingAction === 'confirm-payment'
? 'Confirmando pago...'
: 'Confirmar pago recibido'}
</Text>
</TouchableOpacity>
<TouchableOpacity
accessibilityLabel="Orden cancelada o no pagada"
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={confirmOrderUnpaid}
style={[
styles.unpaidButton,
pendingAction !== null ? styles.disabledButton : null,
]}
>
<Text style={styles.unpaidButtonText}>
{pendingAction === 'mark-unpaid'
? 'Cancelando orden...'
: 'Orden cancelada o no pagada'}
</Text>
</TouchableOpacity>
</View>
) : null}

{timeline ? (
<View style={styles.section}>
<Text style={styles.sectionTitle}>
Historial y propuestas
</Text>

{(timeline.proposals ?? []).filter(
(proposal) => !proposal.commerce_request_item_id,
).length > 0 ? (
<View style={styles.timelineGroup}>
<Text style={styles.timelineGroupTitle}>
Propuestas
</Text>
{(timeline.proposals ?? []).filter(
(proposal) => !proposal.commerce_request_item_id,
).map((proposal) => (
<View key={proposal.id} style={styles.timelineCard}>
<Text style={styles.timelineTitle}>
Propuesta #{proposal.version_number} · {proposalStatusLabel(
proposal.status,
)}
</Text>
<Text style={styles.timelineText}>
Total: {formatCop(proposal.total_amount)}
</Text>
{proposal.proposed_starts_at ? (
<Text style={styles.timelineText}>
Inicio: {formatTimelineDate(proposal.proposed_starts_at)}
</Text>
) : null}
{proposal.note ? (
<Text style={styles.timelineText}>
{proposal.note}
</Text>
) : null}
{proposal.status === 'pending'
&& formalContext?.permissions.can_withdraw_proposal ? (
<TouchableOpacity
accessibilityLabel={`Retirar propuesta ${proposal.version_number}`}
accessibilityRole="button"
disabled={pendingAction !== null}
onPress={() => confirmWithdrawProposal(proposal.id)}
style={[
styles.withdrawButton,
pendingAction !== null
? styles.disabledButton
: null,
]}
>
<Text style={styles.withdrawButtonText}>
{pendingAction === `withdraw:${proposal.id}`
? 'Retirando...'
: 'Retirar propuesta'}
</Text>
</TouchableOpacity>
) : null}
</View>
))}
</View>
) : null}

{(timeline.events ?? []).length > 0 ? (
<View style={styles.timelineGroup}>
<Text style={styles.timelineGroupTitle}>
Movimientos
</Text>
{(timeline.events ?? []).map((event) => (
<View key={event.id} style={styles.timelineCard}>
<Text style={styles.timelineTitle}>
{timelineEventLabel(event.event_type)}
</Text>
<Text style={styles.timelineText}>
{formatTimelineDate(event.created_at)}
</Text>
{event.reason_text ? (
<Text style={styles.timelineText}>
{event.reason_text}
</Text>
) : null}
</View>
))}
</View>
) : null}

{(timeline.proposals ?? []).length === 0
&& (timeline.events ?? []).length === 0 ? (
<Text style={styles.row}>
Aún no hay movimientos registrados.
</Text>
) : null}
</View>
) : (
<View style={styles.section}>
<Text style={styles.sectionTitle}>
Historial
</Text>
<Text style={styles.row}>
No fue posible cargar el historial en este momento.
</Text>
</View>
)}

{requestDetail.customer_note ? (
<View style={styles.section}>
<Text style={styles.sectionTitle}>
Comentario del cliente
</Text>
<Text style={styles.row}>
{requestDetail.customer_note}
</Text>
</View>
) : null}
</ScrollView>

<Modal
animationType="slide"
onRequestClose={() => setIsItemProposalDatePickerVisible(false)}
transparent
visible={isItemProposalDatePickerVisible}
>
<Pressable
onPress={() => setIsItemProposalDatePickerVisible(false)}
style={styles.modalBackdrop}
>
<Pressable
onPress={(event) => event.stopPropagation()}
style={styles.modalSheet}
>
<View style={styles.modalHeader}>
<View style={styles.modalHeaderText}>
<Text style={styles.modalTitle}>
Elige una fecha
</Text>
<Text style={styles.modalSubtitle}>
Selecciona la fecha propuesta para la reserva.
</Text>
</View>
<TouchableOpacity
accessibilityLabel="Cerrar selector de fecha"
accessibilityRole="button"
hitSlop={10}
onPress={() => setIsItemProposalDatePickerVisible(false)}
style={styles.modalCloseButton}
>
<X color="#523C70" size={21} />
</TouchableOpacity>
</View>

<View style={styles.calendarNavigation}>
<TouchableOpacity
accessibilityLabel="Mes anterior"
accessibilityRole="button"
onPress={() => setItemProposalCalendarMonth((current) => (
new Date(
current.getFullYear(),
current.getMonth() - 1,
1,
)
))}
style={styles.calendarNavigationButton}
>
<ChevronLeft color="#523C70" size={22} />
</TouchableOpacity>
<Text style={styles.calendarMonthLabel}>
{itemProposalCalendarMonthLabel}
</Text>
<TouchableOpacity
accessibilityLabel="Mes siguiente"
accessibilityRole="button"
onPress={() => setItemProposalCalendarMonth((current) => (
new Date(
current.getFullYear(),
current.getMonth() + 1,
1,
)
))}
style={styles.calendarNavigationButton}
>
<ChevronRight color="#523C70" size={22} />
</TouchableOpacity>
</View>

<View style={styles.weekdayRow}>
{['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((day) => (
<Text key={day} style={styles.weekdayLabel}>
{day}
</Text>
))}
</View>

<View style={styles.calendarGrid}>
{itemProposalCalendarDays.map((day, index) => {
if (!day) {
return (
<View
key={`empty-${index}`}
style={styles.calendarDayCell}
/>
);
}

const year = itemProposalCalendarMonth.getFullYear();
const month = String(
itemProposalCalendarMonth.getMonth() + 1,
).padStart(2, '0');
const isoDate = `${year}-${month}-${String(day).padStart(2, '0')}`;
const isDisabled = isoDate < todayIso;
const isSelected = isoDate === pendingItemProposalDate;

return (
<TouchableOpacity
accessibilityLabel={`Seleccionar día ${day}`}
accessibilityRole="button"
accessibilityState={{
disabled: isDisabled,
selected: isSelected,
}}
disabled={isDisabled}
key={isoDate}
onPress={() => selectItemProposalCalendarDate(day)}
style={[
styles.calendarDayCell,
isSelected ? styles.calendarDaySelected : null,
]}
>
<Text
style={[
styles.calendarDayText,
isDisabled ? styles.calendarDayDisabledText : null,
isSelected ? styles.calendarDaySelectedText : null,
]}
>
{day}
</Text>
</TouchableOpacity>
);
})}
</View>

<TouchableOpacity
accessibilityLabel="Confirmar fecha propuesta"
accessibilityRole="button"
disabled={
!pendingItemProposalDate
|| pendingItemProposalDate < todayIso
}
onPress={confirmItemProposalDate}
style={[
styles.modalPrimaryButton,
!pendingItemProposalDate
|| pendingItemProposalDate < todayIso
? styles.disabledButton
: null,
]}
>
<Text style={styles.modalPrimaryButtonText}>
Confirmar fecha
</Text>
</TouchableOpacity>
</Pressable>
</Pressable>
</Modal>

<Modal
animationType="slide"
onRequestClose={() => setIsItemProposalTimePickerVisible(false)}
transparent
visible={isItemProposalTimePickerVisible}
>
<Pressable
onPress={() => setIsItemProposalTimePickerVisible(false)}
style={styles.modalBackdrop}
>
<Pressable
onPress={(event) => event.stopPropagation()}
style={styles.modalSheet}
>
<View style={styles.modalHeader}>
<View style={styles.modalHeaderText}>
<Text style={styles.modalTitle}>
Elige una hora
</Text>
<Text style={styles.modalSubtitle}>
Selecciona la hora de inicio propuesta para la reserva.
</Text>
</View>
<TouchableOpacity
accessibilityLabel="Cerrar selector de hora"
accessibilityRole="button"
hitSlop={10}
onPress={() => setIsItemProposalTimePickerVisible(false)}
style={styles.modalCloseButton}
>
<X color="#523C70" size={21} />
</TouchableOpacity>
</View>

<ScrollView
contentContainerStyle={styles.timeOptionsGrid}
showsVerticalScrollIndicator={false}
>
{itemProposalTimeOptions.map((option) => {
const isSelected = option === itemProposalLocalStartTime;

return (
<TouchableOpacity
accessibilityLabel={`Elegir hora ${option}`}
accessibilityRole="button"
accessibilityState={{ selected: isSelected }}
key={option}
onPress={() => selectItemProposalTime(option)}
style={[
styles.timeOption,
isSelected ? styles.timeOptionSelected : null,
]}
>
<Text
style={[
styles.timeOptionText,
isSelected ? styles.timeOptionSelectedText : null,
]}
>
{option}
</Text>
</TouchableOpacity>
);
})}
</ScrollView>
</Pressable>
</Pressable>
</Modal>
</ScreenSafeArea>
);
}

const styles = StyleSheet.create({
reservationCard: {
backgroundColor: '#FFF6DF',
borderColor: '#EFCB75',
borderRadius: 14,
borderWidth: 1,
gap: 8,
padding: 14,
},
reservationTitle: {
color: '#4A3200',
fontSize: 16,
fontWeight: '800',
},
reservationStatus: {
color: '#6A4C00',
fontSize: 15,
fontWeight: '800',
},
reservationRow: {
color: '#5A4A2D',
fontSize: 14,
lineHeight: 20,
},
holdCountdown: {
color: '#7A3E00',
fontSize: 14,
fontWeight: '800',
},
reservationNotice: {
color: '#6A4C00',
fontSize: 13,
fontWeight: '700',
lineHeight: 19,
},
safeArea: {
backgroundColor: '#F8F7FC',
flex: 1,
},
content: {
gap: 16,
padding: 20,
paddingBottom: 36,
},
centered: {
alignItems: 'center',
flex: 1,
justifyContent: 'center',
padding: 28,
},
centeredText: {
color: '#6E6281',
fontSize: 15,
marginTop: 12,
textAlign: 'center',
},
errorTitle: {
color: '#38294E',
fontSize: 20,
fontWeight: '800',
marginTop: 14,
textAlign: 'center',
},
errorText: {
color: '#6E6281',
fontSize: 15,
lineHeight: 22,
marginTop: 8,
textAlign: 'center',
},
header: {
alignItems: 'center',
flexDirection: 'row',
gap: 12,
},
backButton: {
alignItems: 'center',
backgroundColor: '#FFFFFF',
borderRadius: 20,
height: 40,
justifyContent: 'center',
width: 40,
},
headerText: {
flex: 1,
},
eyebrow: {
color: '#7427D5',
fontSize: 13,
fontWeight: '700',
textTransform: 'uppercase',
},
title: {
color: '#38294E',
fontSize: 23,
fontWeight: '800',
marginTop: 2,
},
statusCard: {
backgroundColor: '#EEE5FF',
borderRadius: 16,
padding: 16,
},
statusLabel: {
color: '#6E6281',
fontSize: 13,
},
statusValue: {
color: '#5420A5',
fontSize: 20,
fontWeight: '800',
marginTop: 4,
},
section: {
backgroundColor: '#FFFFFF',
borderRadius: 16,
gap: 8,
padding: 16,
},
sectionTitle: {
color: '#38294E',
fontSize: 17,
fontWeight: '800',
},
input: {
borderColor: '#DDD5E8',
borderRadius: 10,
borderWidth: 1,
color: '#38294E',
fontSize: 15,
paddingHorizontal: 12,
paddingVertical: 11,
},
holdButton: {
alignItems: 'center',
backgroundColor: '#A25800',
borderRadius: 10,
justifyContent: 'center',
minHeight: 46,
paddingHorizontal: 16,
},
holdButtonText: {
color: '#FFFFFF',
fontSize: 15,
fontWeight: '800',
},
proposalButton: {
alignItems: 'center',
backgroundColor: '#5420A5',
borderRadius: 10,
justifyContent: 'center',
minHeight: 46,
paddingHorizontal: 16,
},
proposalButtonText: {
color: '#FFFFFF',
fontSize: 15,
fontWeight: '800',
},

pickerFieldLabel: {
color: '#4A3E58',
fontSize: 13,
fontWeight: '700',
marginTop: 4,
},
pickerField: {
alignItems: 'center',
backgroundColor: '#FFFFFF',
borderColor: '#DCCBEE',
borderRadius: 13,
borderWidth: 1,
flexDirection: 'row',
gap: 10,
minHeight: 52,
paddingHorizontal: 14,
},
pickerFieldText: {
color: '#372849',
flex: 1,
fontSize: 14,
fontWeight: '700',
},
pickerPlaceholderText: {
color: '#8D8497',
fontWeight: '500',
},
modalBackdrop: {
backgroundColor: 'rgba(24, 11, 49, 0.44)',
flex: 1,
justifyContent: 'flex-end',
},
modalSheet: {
backgroundColor: '#FFFFFF',
borderTopLeftRadius: 26,
borderTopRightRadius: 26,
maxHeight: '88%',
paddingBottom: 28,
},
modalHeader: {
alignItems: 'flex-start',
borderBottomColor: '#F0EAF3',
borderBottomWidth: 1,
flexDirection: 'row',
justifyContent: 'space-between',
paddingHorizontal: 20,
paddingVertical: 18,
},
modalHeaderText: {
flex: 1,
paddingRight: 12,
},
modalTitle: {
color: '#261743',
fontSize: 17,
fontWeight: '800',
},
modalSubtitle: {
color: '#786593',
fontSize: 12,
lineHeight: 18,
marginTop: 4,
},
modalCloseButton: {
alignItems: 'center',
height: 34,
justifyContent: 'center',
width: 34,
},
calendarNavigation: {
alignItems: 'center',
flexDirection: 'row',
justifyContent: 'space-between',
paddingHorizontal: 20,
paddingTop: 18,
},
calendarNavigationButton: {
alignItems: 'center',
borderColor: '#E8DDF0',
borderRadius: 18,
borderWidth: 1,
height: 36,
justifyContent: 'center',
width: 36,
},
calendarMonthLabel: {
color: '#372849',
fontSize: 15,
fontWeight: '800',
textTransform: 'capitalize',
},
weekdayRow: {
flexDirection: 'row',
paddingHorizontal: 16,
paddingTop: 18,
},
weekdayLabel: {
color: '#8A7B98',
flex: 1,
fontSize: 12,
fontWeight: '800',
textAlign: 'center',
},
calendarGrid: {
flexDirection: 'row',
flexWrap: 'wrap',
paddingHorizontal: 16,
paddingTop: 10,
},
calendarDayCell: {
alignItems: 'center',
height: 42,
justifyContent: 'center',
marginVertical: 2,
width: '14.2857%',
},
calendarDaySelected: {
backgroundColor: '#7427D5',
borderRadius: 21,
},
calendarDayText: {
color: '#3D2E4D',
fontSize: 14,
fontWeight: '700',
},
calendarDayDisabledText: {
color: '#C7BDCE',
},
calendarDaySelectedText: {
color: '#FFFFFF',
},
modalPrimaryButton: {
alignItems: 'center',
backgroundColor: '#7427D5',
borderRadius: 14,
justifyContent: 'center',
marginHorizontal: 20,
marginTop: 20,
minHeight: 52,
},
modalPrimaryButtonText: {
color: '#FFFFFF',
fontSize: 15,
fontWeight: '800',
},
timeOptionsGrid: {
flexDirection: 'row',
flexWrap: 'wrap',
gap: 10,
padding: 20,
},
timeOption: {
alignItems: 'center',
backgroundColor: '#FFFFFF',
borderColor: '#DCCBEE',
borderRadius: 12,
borderWidth: 1,
justifyContent: 'center',
minHeight: 46,
width: '30.8%',
},
timeOptionSelected: {
backgroundColor: '#7427D5',
borderColor: '#7427D5',
},
timeOptionText: {
color: '#4A3E58',
fontSize: 14,
fontWeight: '800',
},
timeOptionSelectedText: {
color: '#FFFFFF',
},
inputHint: {
color: '#806899',
fontSize: 13,
lineHeight: 19,
},
multilineInput: {
minHeight: 88,
},
row: {
color: '#5C5071',
fontSize: 14,
lineHeight: 21,
},
itemCard: {
borderColor: '#E6E0EF',
borderRadius: 12,
borderWidth: 1,
gap: 5,
padding: 12,
},
itemHeader: {
alignItems: 'center',
flexDirection: 'row',
gap: 8,
},
itemTitle: {
color: '#38294E',
flex: 1,
fontSize: 15,
fontWeight: '700',
},
itemMeta: {
color: '#6E6281',
fontSize: 14,
},
itemStatus: {
color: '#5420A5',
fontSize: 13,
fontWeight: '800',
lineHeight: 19,
},
itemFinalPrice: {
color: '#2E7D4F',
fontSize: 14,
fontWeight: '800',
},
itemCloseReason: {
color: '#7A3B46',
fontSize: 13,
fontWeight: '700',
lineHeight: 19,
},
itemHistory: {
borderTopColor: '#EEE8F3',
borderTopWidth: 1,
gap: 7,
marginTop: 8,
paddingTop: 10,
},
itemHistoryTitle: {
color: '#5C5071',
fontSize: 13,
fontWeight: '800',
},
itemHistoryCard: {
backgroundColor: '#FAF8FC',
borderColor: '#EAE4F1',
borderRadius: 9,
borderWidth: 1,
gap: 3,
padding: 9,
},
itemHistoryText: {
color: '#625572',
fontSize: 12,
lineHeight: 18,
},
itemActions: {
borderTopColor: '#EEE8F3',
borderTopWidth: 1,
gap: 8,
marginTop: 10,
paddingTop: 10,
},
itemActionRow: {
flexDirection: 'row',
gap: 8,
},
itemProposalForm: {
backgroundColor: '#F7F2FC',
borderColor: '#E3D7F0',
borderRadius: 10,
borderWidth: 1,
gap: 9,
marginTop: 10,
padding: 11,
},
itemActionPrimary: {
alignItems: 'center',
backgroundColor: '#5420A5',
borderRadius: 9,
flex: 1,
justifyContent: 'center',
minHeight: 42,
paddingHorizontal: 12,
paddingVertical: 9,
},
itemActionPrimaryText: {
color: '#FFFFFF',
fontSize: 13,
fontWeight: '800',
},
itemActionSecondary: {
alignItems: 'center',
backgroundColor: '#EEE7F3',
borderRadius: 9,
justifyContent: 'center',
minHeight: 42,
paddingHorizontal: 12,
paddingVertical: 9,
},
itemActionSecondaryText: {
color: '#5D4D6C',
fontSize: 13,
fontWeight: '800',
},
itemActionDanger: {
alignItems: 'center',
backgroundColor: '#FCE3E5',
borderColor: '#EABBC0',
borderRadius: 9,
borderWidth: 1,
justifyContent: 'center',
minHeight: 42,
paddingHorizontal: 12,
paddingVertical: 9,
},
itemActionDangerText: {
color: '#8A2533',
fontSize: 13,
fontWeight: '800',
},
proofAccessCard: {
backgroundColor: '#F5F0FA',
borderColor: '#DDD0EA',
borderRadius: 8,
borderWidth: 1,
gap: 5,
marginTop: 8,
padding: 9,
},
proofAccessHint: {
color: '#6E6281',
fontSize: 11,
lineHeight: 16,
},
lineCommentBox: {
backgroundColor: '#F8F4FC',
borderColor: '#E7DDF0',
borderRadius: 10,
borderWidth: 1,
marginTop: 8,
padding: 10,
},
lineCommentLabel: {
color: '#6A4B8B',
fontSize: 12,
fontWeight: '700',
},
lineCommentText: {
color: '#4E405E',
fontSize: 13,
lineHeight: 19,
marginTop: 4,
},
totalCard: {
backgroundColor: '#38294E',
borderRadius: 16,
gap: 7,
padding: 16,
},
totalRow: {
color: '#E9E0F5',
fontSize: 14,
},
totalValue: {
color: '#FFFFFF',
fontSize: 18,
fontWeight: '800',
marginTop: 4,
},
timelineGroup: {
gap: 8,
marginTop: 6,
},
timelineGroupTitle: {
color: '#5C5071',
fontSize: 14,
fontWeight: '700',
},
timelineCard: {
backgroundColor: '#F8F4FC',
borderColor: '#E7DDF0',
borderRadius: 10,
borderWidth: 1,
gap: 4,
padding: 10,
},
timelineTitle: {
color: '#4E405E',
fontSize: 14,
fontWeight: '700',
},
timelineText: {
color: '#6E6281',
fontSize: 13,
lineHeight: 18,
},
actionErrorCard: {
backgroundColor: '#FCE3E5',
borderColor: '#EABBC0',
borderRadius: 14,
borderWidth: 1,
gap: 4,
padding: 14,
},
actionErrorTitle: {
color: '#8A2533',
fontSize: 15,
fontWeight: '800',
},
actionErrorText: {
color: '#7A3B46',
fontSize: 13,
lineHeight: 19,
},
primaryButton: {
alignItems: 'center',
backgroundColor: '#7427D5',
borderRadius: 12,
marginTop: 8,
paddingHorizontal: 18,
paddingVertical: 13,
},
primaryButtonText: {
color: '#FFFFFF',
fontSize: 14,
fontWeight: '800',
},
unpaidButton: {
alignItems: 'center',
backgroundColor: '#F8E8EA',
borderRadius: 12,
marginTop: 10,
paddingHorizontal: 18,
paddingVertical: 13,
},
unpaidButtonText: {
color: '#8A2533',
fontSize: 14,
fontWeight: '800',
},
withdrawButton: {
alignSelf: 'flex-start',
backgroundColor: '#EEE7F3',
borderRadius: 8,
marginTop: 6,
paddingHorizontal: 10,
paddingVertical: 8,
},
withdrawButtonText: {
color: '#5E506B',
fontSize: 12,
fontWeight: '800',
},
disabledButton: {
opacity: 0.55,
},
secondaryButton: {
marginTop: 14,
padding: 12,
},
secondaryButtonText: {
color: '#7427D5',
fontSize: 15,
fontWeight: '700',
},
});
