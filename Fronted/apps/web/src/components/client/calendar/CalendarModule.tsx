'use client';

import { confirmAction } from '@/components/AppDialogs';
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Copy,
  Edit3,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Repeat,
  Settings,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  createCurrentWebCalendarEvent,
  deleteCurrentWebCalendarEvent,
  duplicateCurrentWebCalendarEvent,
  getCurrentWebCalendarBootstrap,
  getCurrentWebCalendarConflicts,
  getCurrentWebCalendarEvent,
  respondCurrentWebCalendarEvent,
  searchCurrentWebCalendarUsers,
  syncCalendarIntegration,
  updateCurrentWebCalendarEvent,
} from '@beeapp/api-client';
import { useIntegrations } from '@/hooks/useIntegrations';
import { getWebAuth } from '@/lib/client/webAuth';
import ModuleNotificationBell from '@/components/client/ModuleNotificationBell';
import ExternalCalendarsModal from './ExternalCalendarsModal';
import {
  homeSearchEmptyCopy,
  useHomeModuleSearch,
  useHomeSearch,
} from '@/components/client/home/HomeSearchContext';
import type {
  Calendar,
  CalendarConflict,
  CalendarEvent,
  CalendarEventAttendee,
  CalendarEventKind,
  CalendarEventSource,
  CalendarPreferences,
  CalendarUserSearchResult,
  CreateCalendarEventPayload,
  UpdateCalendarEventPayload,
} from '@beeapp/shared-types';
import { useAuth } from '@/lib/auth/AuthProvider';

type CalendarViewMode = 'day' | 'week' | 'month';
type CalendarQuickFilter = 'all' | 'next7' | 'past7' | 'virtual' | 'in_person';

type EventFormValues = {
  calendarId: string;
  title: string;
  description: string;
  eventKind: CalendarEventKind;
  color: string;
  isAllDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  locationName: string;
  locationAddress: string;
  meetingUrl: string;
  notificationsEnabled: boolean;
  attendeeIds: string[];
  reminderMinutes: number[];
};

const CALENDAR_COLORS = [
  '#6025D2',
  '#2563EB',
  '#0891B2',
  '#059669',
  '#65A30D',
  '#CA8A04',
  '#EA580C',
  '#DC2626',
  '#DB2777',
  '#9333EA',
  '#475569',
];

function padNumber(
  value: number,
): string {
  return String(value).padStart(2, '0');
}

function formatDateKey(
  date: Date,
): string {
  return [
    date.getFullYear(),
    padNumber(date.getMonth() + 1),
    padNumber(date.getDate()),
  ].join('-');
}

function parseDateKey(
  value: string,
): Date {
  const [year, month, day] = value
    .split('-')
    .map(Number);

  return new Date(
    year,
    month - 1,
    day,
    12,
    0,
    0,
    0,
  );
}

function formatMonthLabel(
  date: Date,
): string {
  const label = date.toLocaleDateString(
    'es-CO',
    {
      month: 'long',
      year: 'numeric',
    },
  );
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatSelectedDate(
  date: Date,
): string {
  return date.toLocaleDateString(
    'es-CO',
    {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    },
  );
}

function getMonthRange(
  monthDate: Date,
): {
  range_start: string;
  range_end: string;
} {
  const rangeStart = new Date(
    monthDate.getFullYear(),
    monthDate.getMonth(),
    1,
    0,
    0,
    0,
    0,
  );

  const rangeEnd = new Date(
    monthDate.getFullYear(),
    monthDate.getMonth() + 1,
    1,
    0,
    0,
    0,
    0,
  );

  return {
    range_start: rangeStart.toISOString(),
    range_end: rangeEnd.toISOString(),
  };
}

function getCalendarDays(
  visibleMonth: Date,
): Date[] {
  const firstDayOfMonth = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth(),
    1,
  );

  const mondayOffset =
    (firstDayOfMonth.getDay() + 6) % 7;

  const gridStart = new Date(firstDayOfMonth);

  gridStart.setDate(
    firstDayOfMonth.getDate() - mondayOffset,
  );

  return Array.from(
    {
      length: 42,
    },
    (_, index) => {
      const nextDay = new Date(gridStart);

      nextDay.setDate(gridStart.getDate() + index);

      return nextDay;
    },
  );
}

function isSameDate(
  firstDate: Date,
  secondDate: Date,
): boolean {
  return (
    firstDate.getFullYear() === secondDate.getFullYear()
    && firstDate.getMonth() === secondDate.getMonth()
    && firstDate.getDate() === secondDate.getDate()
  );
}

function getEventStartDate(
  event: CalendarEvent,
): Date | null {
  const sourceValue = event.is_all_day
    ? event.starts_on
    : event.starts_at;

  if (!sourceValue) {
    return null;
  }

  const eventDate = event.is_all_day
    ? parseDateKey(sourceValue)
    : new Date(sourceValue);

  return Number.isNaN(eventDate.getTime())
    ? null
    : eventDate;
}

function getEventEndDate(
  event: CalendarEvent,
): Date | null {
  const sourceValue = event.is_all_day
    ? event.ends_on
    : event.ends_at;

  if (!sourceValue) {
    return null;
  }

  const eventDate = event.is_all_day
    ? parseDateKey(sourceValue)
    : new Date(sourceValue);

  return Number.isNaN(eventDate.getTime())
    ? null
    : eventDate;
}

function eventOverlapsDay(
  event: CalendarEvent,
  date: Date,
): boolean {
  const dayStart = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    0,
    0,
    0,
    0,
  );

  const nextDay = new Date(dayStart);

  nextDay.setDate(dayStart.getDate() + 1);

  if (event.is_all_day) {
    if (!event.starts_on || !event.ends_on) {
      return false;
    }

    const eventStart = parseDateKey(event.starts_on);
    const eventEnd = parseDateKey(event.ends_on);

    return (
      eventStart < nextDay
      && eventEnd > dayStart
    );
  }

  const eventStart = getEventStartDate(event);
  const eventEnd = getEventEndDate(event);

  if (!eventStart || !eventEnd) {
    return false;
  }

  return (
    eventStart < nextDay
    && eventEnd > dayStart
  );
}

function formatEventDate(
  event: CalendarEvent,
): string | null {
  const start = getEventStartDate(event);

  if (!start) {
    return null;
  }

  const dateOptions: Intl.DateTimeFormatOptions = {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  };

  if (event.is_all_day) {
    const end = getEventEndDate(event);

    const startLabel = start.toLocaleDateString(
      'es-CO',
      dateOptions,
    );

    if (end && !isSameDate(start, end)) {
      const endLabel = end.toLocaleDateString(
        'es-CO',
        dateOptions,
      );

      return `${startLabel} – ${endLabel}`;
    }

    return startLabel;
  }

  return start.toLocaleDateString(
    'es-CO',
    dateOptions,
  );
}

function formatEventTime(
  event: CalendarEvent,
): string {
  if (event.is_all_day) {
    return 'Todo el día';
  }

  const start = getEventStartDate(event);
  const end = getEventEndDate(event);

  if (!start || !end) {
    return 'Horario no disponible';
  }

  const timeOptions: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
  };

  return `${start.toLocaleTimeString(
    'es-CO',
    timeOptions,
  )} – ${end.toLocaleTimeString(
    'es-CO',
    timeOptions,
  )}`;
}

function getMeetingUrl(
  event: CalendarEvent,
): string | null {
  const primaryConference = event.conferences?.find(
    (conference) => conference.is_primary,
  );

  if (primaryConference?.join_url) {
    return primaryConference.join_url;
  }

  const conference = event.conferences?.find(
    (item) => Boolean(item.join_url),
  );

  if (conference?.join_url) {
    return conference.join_url;
  }

  if (event.location_maps_url) {
    return event.location_maps_url;
  }

  return null;
}

function getDurationLabel(
  event: CalendarEvent,
): string | null {
  if (event.is_all_day) {
    return null;
  }

  const start = getEventStartDate(event);
  const end = getEventEndDate(event);

  if (!start || !end) {
    return null;
  }

  const durationMinutes = Math.max(
    0,
    Math.round(
      (end.getTime() - start.getTime()) / 60_000,
    ),
  );

  if (durationMinutes < 60) {
    return `${durationMinutes} min`;
  }

  const hours = Math.floor(durationMinutes / 60);
  const minutes = durationMinutes % 60;

  return minutes
    ? `${hours} h ${minutes} min`
    : `${hours} h`;
}

const EVENT_KIND_LABELS: Record<CalendarEventKind, string> = {
  in_person: 'Presencial',
  virtual: 'Virtual',
  hybrid: 'Híbrido',
};

const SOURCE_LABELS: Record<CalendarEventSource, string> = {
  beeapp: 'Buddy',
  google: 'Google',
  microsoft: 'Outlook',
  detached: 'Externa',
};

function looksLikeCode(value: string): boolean {
  const text = value.trim();
  return (
    /^[0-9a-f]{8}-[0-9a-f-]{8,}$/i.test(text)
    || /^[0-9a-f]{16,}$/i.test(text)
  );
}

function readableText(
  value: string | null | undefined,
  fallback: string,
): string {
  const text = (value || '').trim();
  if (!text || looksLikeCode(text)) return fallback;
  return text;
}

function eventKindLabel(event: CalendarEvent): string {
  const custom = event.custom_type_name?.trim().toLowerCase().replace(/[_-]+/g, ' ');
  if (custom === 'in person' || custom === 'presencial') return 'Presencial';
  if (custom === 'virtual') return 'Virtual';
  if (custom === 'hybrid' || custom === 'hibrido' || custom === 'híbrido') return 'Híbrido';
  if (custom && !looksLikeCode(custom)) {
    return event.custom_type_name!.trim();
  }
  return EVENT_KIND_LABELS[event.event_kind] || 'Evento';
}

function calendarDisplayName(
  calendars: Calendar[],
  event: CalendarEvent,
): string {
  const match = calendars.find((calendar) => calendar.id === event.calendar_id);
  const name = readableText(match?.name, '');
  if (name) return name;
  if (match?.is_default) return 'Mi agenda';
  return SOURCE_LABELS[event.source] || 'Agenda';
}

function personName(
  attendee: CalendarEventAttendee | undefined,
  fallback: string,
): string {
  const metadataName = typeof attendee?.metadata?.display_name === 'string'
    ? attendee.metadata.display_name
    : '';
  return readableText(
    attendee?.external_display_name || metadataName || attendee?.external_email,
    fallback,
  );
}

function organizerLabel(
  event: CalendarEvent,
  currentUserId?: string | null,
): string {
  if (currentUserId && event.organizer_id === currentUserId) return 'Tú';
  const attendee = event.attendees?.find((item) => (
    item.is_organizer || item.attendee_user_id === event.organizer_id
  ));
  return personName(attendee, 'Organizador');
}

function attendeeLabel(
  attendee: CalendarEventAttendee,
  currentUserId?: string | null,
): string {
  if (currentUserId && attendee.attendee_user_id === currentUserId) return 'Tú';
  return personName(
    attendee,
    attendee.is_organizer ? 'Organizador' : 'Participante',
  );
}

function getInitials(
  value: string,
): string {
  const initials = value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
    .toUpperCase();

  return initials || '?';
}

function isoToFormDateTime(
  value: string | null,
): {
  date: string;
  time: string;
} {
  if (!value) {
    return {
      date: '',
      time: '',
    };
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return {
      date: '',
      time: '',
    };
  }

  return {
    date: formatDateKey(date),
    time: [
      padNumber(date.getHours()),
      padNumber(date.getMinutes()),
    ].join(':'),
  };
}

function buildTimedIso(
  dateValue: string,
  timeValue: string,
): string {
  return new Date(
    `${dateValue}T${timeValue || '00:00'}:00`,
  ).toISOString();
}

function getInitialEventForm(
  selectedDate: Date,
  defaultCalendarId: string,
  preferences: CalendarPreferences | null,
): EventFormValues {
  const selectedDateKey = formatDateKey(selectedDate);

  return {
    calendarId: defaultCalendarId,
    title: '',
    description: '',
    eventKind: preferences?.default_event_kind || 'in_person',
    color: preferences?.default_event_color || '#6025D2',
    isAllDay: false,
    startDate: selectedDateKey,
    startTime: '09:00',
    endDate: selectedDateKey,
    endTime: '10:00',
    locationName: '',
    locationAddress: '',
    meetingUrl: '',
    notificationsEnabled: true,
    attendeeIds: [],
    reminderMinutes: [30],
  };
}

function getEventFormValues(
  event: CalendarEvent,
): EventFormValues {
  const startsAt = isoToFormDateTime(event.starts_at);
  const endsAt = isoToFormDateTime(event.ends_at);
  const existingAttendeeIds = (event.attendees || [])
    .filter((a) => !a.is_organizer && a.attendee_user_id && a.response_status !== 'removed')
    .map((a) => a.attendee_user_id as string);
  const existingReminders = (event.reminders || [])
    .map((r) => r.offset_minutes)
    .filter((m): m is number => typeof m === 'number');

  return {
    calendarId: event.calendar_id,
    title: event.title,
    description: event.description || '',
    eventKind: event.event_kind,
    color: event.color,
    isAllDay: event.is_all_day,
    startDate: event.is_all_day
      ? event.starts_on || ''
      : startsAt.date,
    startTime: startsAt.time || '09:00',
    endDate: event.is_all_day
      ? event.ends_on || ''
      : endsAt.date,
    endTime: endsAt.time || '10:00',
    locationName: event.location_name || '',
    locationAddress: event.location_address || '',
    meetingUrl: getMeetingUrl(event) || '',
    notificationsEnabled: event.notifications_enabled,
    attendeeIds: existingAttendeeIds,
    reminderMinutes: existingReminders.length > 0 ? existingReminders : [30],
  };
}

function getErrorMessage(
  error: unknown,
  fallback: string,
): string {
  return error instanceof Error
    ? error.message
    : fallback;
}

export default function CalendarModule() {
  const { profile } = useAuth();
  const homeSearch = useHomeModuleSearch('evento');
  const { pendingHit, consumePendingHit } = useHomeSearch();
  const today = useMemo(
    () => new Date(),
    [],
  );

  const [visibleMonth, setVisibleMonth] =
    useState(
      () => new Date(
        today.getFullYear(),
        today.getMonth(),
        1,
      ),
    );

  const [selectedDate, setSelectedDate] =
    useState(today);

  const [events, setEvents] = useState<
    CalendarEvent[]
  >([]);

  const [calendars, setCalendars] = useState<
    Calendar[]
  >([]);

  const [preferences, setPreferences] =
    useState<CalendarPreferences | null>(null);

  const [selectedEventId, setSelectedEventId] =
    useState<string | null>(null);
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [quickFilter, setQuickFilter] = useState<CalendarQuickFilter>('all');
  const [externalModalOpen, setExternalModalOpen] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('external') === '1') {
      setExternalModalOpen(true);
    }
  }, []);

  useEffect(() => {
    if (pendingHit?.kind !== 'evento') return;
    const hitId = pendingHit.id;
    setSelectedEventId(hitId);
    consumePendingHit();
    void getCurrentWebCalendarEvent(hitId)
      .then((res) => {
        if (!res.event) return;
        setEvents((curr) =>
          curr.some((item) => item.id === res.event.id)
            ? curr
            : [...curr, res.event],
        );
        const start = getEventStartDate(res.event);
        if (start) {
          setSelectedDate(start);
          setVisibleMonth(new Date(start.getFullYear(), start.getMonth(), 1));
        }
      })
      .catch(() => undefined);
  }, [consumePendingHit, pendingHit]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] =
    useState(false);

  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] =
    useState<string | null>(null);

  const [successMessage, setSuccessMessage] =
    useState<string | null>(null);

  const [eventModalOpen, setEventModalOpen] =
    useState(false);

  const [editingEvent, setEditingEvent] =
    useState<CalendarEvent | null>(null);

  const [conflicts, setConflicts] = useState<
    CalendarConflict[]
  >([]);

  const calendarDays = useMemo(
    () => getCalendarDays(visibleMonth),
    [visibleMonth],
  );

  const loadCalendar = useCallback(
    async (showRefresh = false) => {
      if (showRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        setErrorMessage(null);

        const range = getMonthRange(visibleMonth);

        const response =
          await getCurrentWebCalendarBootstrap(range);

        setEvents(response.events);
        setCalendars(response.calendars);
        setPreferences(response.preferences);

        setSelectedEventId((currentId) => (
          response.events.some(
            (event) => event.id === currentId,
          )
            ? currentId
            : null
        ));
      } catch (error) {
        setErrorMessage(
          getErrorMessage(
            error,
            'No fue posible cargar la Agenda.',
          ),
        );
        setEvents([]);
        setCalendars([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [visibleMonth],
  );

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar]);

  const { connections } = useIntegrations();
  const calendarAccountKey = connections
    .filter((connection) => (
      connection.status === 'connected'
      && connection.capabilities.includes('calendar')
    ))
    .map((connection) => connection.id)
    .sort()
    .join(',');
  const loadCalendarRef = useRef(loadCalendar);
  const lastAccountSyncAtRef = useRef(0);
  const accountSyncInFlightRef = useRef(false);
  loadCalendarRef.current = loadCalendar;

  useEffect(() => {
    if (!calendarAccountKey) return undefined;

    const accountIds = calendarAccountKey.split(',');
    let cancelled = false;

    const run = () => {
      const now = Date.now();
      if (
        cancelled
        || accountSyncInFlightRef.current
        || document.visibilityState === 'hidden'
        || now - lastAccountSyncAtRef.current < 90_000
      ) {
        return;
      }

      lastAccountSyncAtRef.current = now;
      accountSyncInFlightRef.current = true;

      void (async () => {
        try {
          const auth = await getWebAuth();
          await Promise.all(accountIds.map((accountId) => (
            syncCalendarIntegration(auth, accountId, {}).catch(() => undefined)
          )));
          if (!cancelled) await loadCalendarRef.current(true);
        } finally {
          accountSyncInFlightRef.current = false;
        }
      })();
    };

    run();

    const intervalId = window.setInterval(run, 3 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };

    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [calendarAccountKey]);

  const showSuccess = (
    message: string,
  ) => {
    setErrorMessage(null);
    setSuccessMessage(message);

    window.setTimeout(() => {
      setSuccessMessage((current) => (
        current === message
          ? null
          : current
      ));
    }, 4_000);
  };

  const selectedEvent = useMemo(
    () => events.find(
      (event) => event.id === selectedEventId,
    ) || null,
    [
      events,
      selectedEventId,
    ],
  );

  const eventsForSelectedDate = useMemo(() => {
    const dateEvents = events.filter((event) =>
      eventOverlapsDay(event, selectedDate),
    );

    return [...dateEvents].sort((left, right) => {
      if (left.is_all_day !== right.is_all_day) {
        return left.is_all_day ? -1 : 1;
      }

      return (
        (getEventStartDate(left)?.getTime() || 0)
        - (getEventStartDate(right)?.getTime() || 0)
      );
    });
  }, [
    events,
    selectedDate,
  ]);

  const listedDayEvents = useMemo(() => {
    const applyQuickFilter = (list: CalendarEvent[]): CalendarEvent[] => {
      if (quickFilter === 'all') return list;
      const now = new Date();
      const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const plus7 = new Date(startToday.getTime() + 7 * 24 * 60 * 60 * 1000);
      const minus7 = new Date(startToday.getTime() - 7 * 24 * 60 * 60 * 1000);

      return list.filter((event) => {
        if (quickFilter === 'virtual') {
          return event.event_kind === 'virtual' || event.event_kind === 'hybrid' || Boolean(getMeetingUrl(event));
        }
        if (quickFilter === 'in_person') {
          return event.event_kind === 'in_person' || event.event_kind === 'hybrid';
        }
        const start = getEventStartDate(event);
        if (!start) return false;
        if (quickFilter === 'next7') {
          return start >= startToday && start <= plus7;
        }
        if (quickFilter === 'past7') {
          return start >= minus7 && start <= now;
        }
        return true;
      });
    };

    if (homeSearch.hasActiveQuery) {
      return applyQuickFilter([...events])
        .filter((event) => (
          homeSearch.matchesQuery(
            event.title,
            event.description,
            event.location_name,
            event.location_address,
          )
        ))
        .sort((left, right) => {
          if (left.is_all_day !== right.is_all_day) {
            return left.is_all_day ? -1 : 1;
          }
          return (
            (getEventStartDate(left)?.getTime() || 0)
            - (getEventStartDate(right)?.getTime() || 0)
          );
        });
    }

    if (quickFilter === 'next7' || quickFilter === 'past7') {
      return applyQuickFilter([...events]).sort((left, right) => (
        (getEventStartDate(left)?.getTime() || 0) - (getEventStartDate(right)?.getTime() || 0)
      ));
    }

    if (viewMode === 'week') {
      const dayOfWeek = (selectedDate.getDay() + 6) % 7;
      const weekStart = new Date(
        selectedDate.getFullYear(),
        selectedDate.getMonth(),
        selectedDate.getDate() - dayOfWeek,
      );
      const weekDays = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(weekStart);
        d.setDate(weekStart.getDate() + i);
        return d;
      });
      const weekEvents = events.filter((ev) =>
        weekDays.some((d) => eventOverlapsDay(ev, d)),
      );
      return applyQuickFilter(weekEvents).sort((left, right) => (
        (getEventStartDate(left)?.getTime() || 0) - (getEventStartDate(right)?.getTime() || 0)
      ));
    }

    return applyQuickFilter(eventsForSelectedDate);
  }, [
    events,
    eventsForSelectedDate,
    homeSearch,
    quickFilter,
    selectedDate,
    viewMode,
  ]);

  const eventsByDate = useMemo(() => {
    const result = new Map<string, CalendarEvent[]>();

    calendarDays.forEach((date) => {
      result.set(
        formatDateKey(date),
        events.filter((event) =>
          eventOverlapsDay(event, date),
        ),
      );
    });

    return result;
  }, [
    calendarDays,
    events,
  ]);

  const defaultCalendar = useMemo(
    () => calendars.find(
      (calendar) => (
        calendar.is_default
        && !calendar.is_archived
      ),
    ) || calendars.find(
      (calendar) => !calendar.is_archived,
    ) || null,
    [calendars],
  );

  const handlePreviousMonth = () => {
    setVisibleMonth((current) => new Date(
      current.getFullYear(),
      current.getMonth() - 1,
      1,
    ));
  };

  const handleNextMonth = () => {
    setVisibleMonth((current) => new Date(
      current.getFullYear(),
      current.getMonth() + 1,
      1,
    ));
  };

  const handleToday = () => {
    setVisibleMonth(new Date(
      today.getFullYear(),
      today.getMonth(),
      1,
    ));
    setSelectedDate(today);
  };

  const openCreateModal = () => {
    if (!defaultCalendar) {
      setErrorMessage(
        'No tienes un calendario disponible para crear eventos.',
      );
      return;
    }

    setEditingEvent(null);
    setConflicts([]);
    setEventModalOpen(true);
  };

  const openEditModal = (
    event: CalendarEvent,
  ) => {
    if (event.can_edit === false) {
      setErrorMessage(
        'No tienes permisos para editar este evento.',
      );
      return;
    }

    setEditingEvent(event);
    setConflicts([]);
    setEventModalOpen(true);
  };

  const handleSaveEvent = async (
    values: EventFormValues,
  ) => {
    if (!values.title.trim()) {
      throw new Error(
        'Ingresa un título para el evento.',
      );
    }

    if (!values.calendarId) {
      throw new Error(
        'Selecciona un calendario.',
      );
    }

    const payload: CreateCalendarEventPayload = {
      calendar_id: values.calendarId,
      title: values.title.trim(),
      description: values.description.trim() || null,
      event_kind: values.eventKind,
      color: values.color,
      is_all_day: values.isAllDay,
      timezone: preferences?.timezone || 'America/Bogota',
      location_name: values.locationName.trim() || null,
      location_address: values.locationAddress.trim() || null,
      is_private: false,
      notifications_enabled: values.notificationsEnabled,
      tag_ids: [],
      attendee_ids: values.attendeeIds,
      reminders: values.reminderMinutes.map((minutes) => ({
        offset_minutes: minutes,
        channel: 'in_app' as const,
      })),
      recurrence: null,
      conferences: values.meetingUrl.trim()
        ? [
          {
            provider: 'external',
            label: 'Videollamada',
            join_url: values.meetingUrl.trim(),
            is_primary: true,
          },
        ]
        : [],
      starts_at: null,
      ends_at: null,
      starts_on: null,
      ends_on: null,
    };

    if (values.isAllDay) {
      if (!values.startDate || !values.endDate) {
        throw new Error(
          'Selecciona la fecha de inicio y finalización.',
        );
      }

      const startDate = parseDateKey(values.startDate);
      const endDate = parseDateKey(values.endDate);

      if (endDate <= startDate) {
        throw new Error(
          'La fecha final debe ser posterior a la fecha inicial.',
        );
      }

      payload.starts_on = values.startDate;
      payload.ends_on = values.endDate;
    } else {
      if (
        !values.startDate
        || !values.startTime
        || !values.endDate
        || !values.endTime
      ) {
        throw new Error(
          'Completa la fecha y hora de inicio y finalización.',
        );
      }

      const startsAt = buildTimedIso(
        values.startDate,
        values.startTime,
      );

      const endsAt = buildTimedIso(
        values.endDate,
        values.endTime,
      );

      if (
        new Date(endsAt).getTime()
        <= new Date(startsAt).getTime()
      ) {
        throw new Error(
          'La hora de finalización debe ser posterior al inicio.',
        );
      }

      payload.starts_at = startsAt;
      payload.ends_at = endsAt;
    }

    const updatePayload: UpdateCalendarEventPayload = {
      title: payload.title,
      description: payload.description,
      event_kind: payload.event_kind,
      color: payload.color,
      is_all_day: payload.is_all_day,
      starts_at: payload.starts_at,
      ends_at: payload.ends_at,
      starts_on: payload.starts_on,
      ends_on: payload.ends_on,
      timezone: payload.timezone,
      location_name: payload.location_name,
      location_address: payload.location_address,
      notifications_enabled: payload.notifications_enabled,
      attendee_ids: payload.attendee_ids,
      reminders: payload.reminders,
      conferences: payload.conferences,
    };

    try {
      setSaving(true);
      setConflicts([]);

      const conflictResponse =
        await getCurrentWebCalendarConflicts({
          is_all_day: values.isAllDay,
          starts_at: payload.starts_at,
          ends_at: payload.ends_at,
          starts_on: payload.starts_on,
          ends_on: payload.ends_on,
          exclude_event_id: editingEvent?.id,
        });

      setConflicts(conflictResponse.conflicts);

      if (editingEvent) {
        const updated = await updateCurrentWebCalendarEvent(
          editingEvent.id,
          updatePayload,
        );

        setEvents((current) => current.map((event) => (
          event.id === editingEvent.id
            ? ({
              ...event,
              ...updated.event,
              title: payload.title,
              description: payload.description ?? null,
              color: payload.color || event.color,
              event_kind: payload.event_kind || event.event_kind,
              is_all_day: payload.is_all_day,
              starts_at: payload.starts_at,
              ends_at: payload.ends_at,
              starts_on: payload.starts_on,
              ends_on: payload.ends_on,
              timezone: payload.timezone || event.timezone,
              location_name: payload.location_name ?? null,
              location_address: payload.location_address ?? null,
              notifications_enabled: payload.notifications_enabled !== false,
            } as CalendarEvent)
            : event
        )));

        showSuccess(
          'Evento actualizado correctamente.',
        );
      } else {
        await createCurrentWebCalendarEvent(payload);

        showSuccess(
          'Evento creado correctamente.',
        );
      }

      setEventModalOpen(false);
      setEditingEvent(null);

      await loadCalendar(true);
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (event: CalendarEvent) => {
    try {
      setSaving(true);
      const duplicated = await duplicateCurrentWebCalendarEvent(event.id, {
        calendar_id: event.calendar_id,
        include_attendees: true,
        include_reminders: true,
      });
      await loadCalendar(true);
      if (duplicated.event?.id) {
        setSelectedEventId(duplicated.event.id);
      }
      showSuccess('Evento duplicado correctamente.');
    } catch (error) {
      setErrorMessage(
        getErrorMessage(error, 'No fue posible duplicar el evento.'),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (
    event: CalendarEvent,
  ) => {
    if (event.can_delete === false) {
      setErrorMessage(
        'No tienes permisos para eliminar este evento.',
      );
      return;
    }

    const confirmed = await confirmAction(
      `¿Deseas eliminar “${event.title}”?`,
    );

    if (!confirmed) {
      return;
    }

    try {
      setSaving(true);

      await deleteCurrentWebCalendarEvent(event.id);

      setSelectedEventId(null);
      showSuccess('Evento eliminado correctamente.');

      await loadCalendar(true);
    } catch (error) {
      setErrorMessage(
        getErrorMessage(
          error,
          'No fue posible eliminar el evento.',
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRsvp = async (
    responseStatus: 'accepted' | 'declined',
  ) => {
    if (!selectedEvent) {
      return;
    }

    try {
      setSaving(true);

      await respondCurrentWebCalendarEvent(
        selectedEvent.id,
        responseStatus,
      );

      showSuccess(
        responseStatus === 'accepted'
          ? 'Confirmaste tu asistencia.'
          : 'Rechazaste la invitación.',
      );

      await loadCalendar(true);
    } catch (error) {
      setErrorMessage(
        getErrorMessage(
          error,
          'No fue posible actualizar tu respuesta.',
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  const openDayEvent = (eventId: string) => {
    setSelectedEventId(eventId);
  };

  return (
    <div className="flex h-full max-h-full min-h-0 select-none flex-col overflow-y-auto overscroll-contain bg-[#F7F4FB] md:grid md:grid-cols-[minmax(300px,360px)_minmax(0,1fr)] md:overflow-hidden">
      <aside className={`${selectedEvent ? 'hidden md:flex' : 'flex'} shrink-0 flex-col border-b border-[#E4D8F2] bg-white md:h-full md:min-h-0 md:overflow-hidden md:border-b-0 md:border-r`}>
        <div className="shrink-0 space-y-3 border-b border-neutral-100 p-4">
          <div className="flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() => setExternalModalOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-neutral-200 px-3 text-xs font-medium text-neutral-700 hover:bg-neutral-50 hover:text-brand-primary"
              title="Gestionar calendarios externos"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Externos</span>
            </button>
            <div className="flex items-center gap-1">
              <ModuleNotificationBell moduleId="calendar" placement="header" />
              <button
                type="button"
                onClick={() => void loadCalendar(true)}
                disabled={loading || refreshing || saving}
                title="Actualizar agenda"
                className="rounded-lg p-2 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-brand-primary disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={handleToday}
                className="h-8 rounded-full border border-neutral-200 px-3 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
              >
                Hoy
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={handlePreviousMonth}
              title="Mes anterior"
              className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h2 className="text-sm font-semibold text-neutral-900">
              {formatMonthLabel(visibleMonth)}
            </h2>
            <button
              type="button"
              onClick={handleNextMonth}
              title="Mes siguiente"
              className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid shrink-0 auto-rows-max grid-cols-7 content-start bg-neutral-50 pb-4 md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain">
            {[
              'Lun',
              'Mar',
              'Mié',
              'Jue',
              'Vie',
              'Sáb',
              'Dom',
            ].map((label) => (
              <div
                key={label}
                className="border-b border-neutral-200 py-1.5 text-center text-[9px] font-semibold uppercase text-neutral-400"
              >
                {label}
              </div>
            ))}

            {calendarDays.map((date) => {
              const dateKey = formatDateKey(date);
              const dayEvents = eventsByDate.get(dateKey) || [];
              const isCurrentMonth =
                date.getMonth() === visibleMonth.getMonth();

              const isSelected = isSameDate(
                date,
                selectedDate,
              );

              const isToday = isSameDate(
                date,
                today,
              );

              return (
                <button
                  key={dateKey}
                  type="button"
                  onClick={() => {
                    setSelectedDate(date);
                    setSelectedEventId(null);
                  }}
                  className={`flex min-h-10 flex-col items-center justify-center gap-0.5 border-b border-r border-neutral-200 px-0.5 py-1.5 text-center text-[11px] transition-colors ${
                    isSelected
                      ? 'bg-brand-primary/10 text-brand-primary'
                      : isCurrentMonth
                        ? 'bg-white text-neutral-700 hover:bg-neutral-100'
                        : 'bg-neutral-50 text-neutral-400'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full leading-none ${
                      isToday
                        ? 'bg-brand-primary font-semibold text-white'
                        : ''
                    }`}
                  >
                    {date.getDate()}
                  </span>

                  {dayEvents.length > 0 ? (
                    <div className="flex h-1.5 justify-center gap-0.5">
                      {dayEvents.slice(0, 3).map((event) => (
                        <span
                          key={event.id}
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor: event.color,
                          }}
                        />
                      ))}
                    </div>
                  ) : null}
                </button>
              );
            })}
        </div>
      </aside>

      <main className="flex min-h-[340px] min-w-0 flex-1 flex-col bg-[#FAF8FC] md:h-full md:max-h-full md:min-h-0 md:overflow-hidden">
        {selectedEvent ? (
          <CalendarEventPanel
            event={selectedEvent}
            calendars={calendars}
            currentUserId={profile?.id}
            saving={saving}
            onBack={() => setSelectedEventId(null)}
            onEdit={() => openEditModal(selectedEvent)}
            onDuplicate={() => {
              void handleDuplicate(selectedEvent);
            }}
            onDelete={() => {
              void handleDelete(selectedEvent);
            }}
            onRsvp={(responseStatus) => {
              void handleRsvp(responseStatus);
            }}
          />
        ) : (
          <>
            <header className="shrink-0 border-b border-[#E7DDF2] bg-white px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-primary">
                    {viewMode === 'week' ? 'Vista semanal' : viewMode === 'day' ? 'Agenda del día' : 'Día seleccionado'}
                  </p>
                  <h2 className="mt-0.5 text-base font-semibold capitalize text-neutral-900">
                    {formatSelectedDate(selectedDate)}
                  </h2>
                  <p className="mt-1 text-xs text-neutral-500">
                    {loading
                      ? 'Cargando eventos...'
                      : homeSearch.hasActiveQuery
                        ? `${listedDayEvents.length} coincidencia(s)`
                        : `${listedDayEvents.length} evento(s)`}
                  </p>
                </div>
                <div className="flex w-full shrink-0 flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
                  <div className="inline-flex rounded-xl border border-neutral-200 bg-neutral-50 p-0.5 text-xs font-semibold">
                    {(
                      [
                        { id: 'day', label: 'Día' },
                        { id: 'week', label: 'Semana' },
                        { id: 'month', label: 'Mes' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setViewMode(mode.id)}
                        className={`rounded-lg px-2.5 py-1 transition-colors ${
                          viewMode === mode.id
                            ? 'bg-white text-brand-primary shadow-sm'
                            : 'text-neutral-500 hover:text-neutral-800'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={openCreateModal}
                    disabled={saving}
                    className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-brand-primary px-3.5 text-xs font-semibold text-white hover:bg-brand-dark disabled:opacity-50 sm:px-4"
                  >
                    <Plus className="h-4 w-4" />
                    Nuevo evento
                  </button>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'all', label: 'Todos' },
                    { id: 'next7', label: 'Próximos 7 días' },
                    { id: 'past7', label: 'Pasados 7 días' },
                    { id: 'virtual', label: 'Virtuales' },
                    { id: 'in_person', label: 'Presenciales' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setQuickFilter(item.id)}
                    className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                      quickFilter === item.id
                        ? 'bg-brand-primary text-white'
                        : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {errorMessage ? (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 px-3 py-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <p className="flex-1 text-xs text-red-700">{errorMessage}</p>
                  <button type="button" onClick={() => setErrorMessage(null)} className="text-red-600">×</button>
                </div>
              ) : null}

              {successMessage ? (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <p className="flex-1 text-xs text-emerald-700">{successMessage}</p>
                  <button type="button" onClick={() => setSuccessMessage(null)} className="text-emerald-600">×</button>
                </div>
              ) : null}
            </header>

            <div className="h-0 min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 pb-6 [scrollbar-gutter:stable]">
              {loading ? (
                <div className="mx-auto max-w-2xl space-y-3">
                  {[1, 2, 3].map((index) => (
                    <div key={index} className="h-20 animate-pulse rounded-2xl bg-white" />
                  ))}
                </div>
              ) : listedDayEvents.length === 0 ? (
                <div className="mx-auto flex max-w-md flex-col items-center rounded-2xl border border-[#E7DDF2] bg-white px-6 py-12 text-center">
                  <CalendarDays className="h-12 w-12 text-neutral-300" />
                  {homeSearch.hasActiveQuery ? (
                    <>
                      <p className="mt-3 text-sm font-semibold text-[#432064]">
                        {homeSearchEmptyCopy(homeSearch.query).title}
                      </p>
                      <p className="mt-1 text-xs text-[#786593]">
                        {homeSearchEmptyCopy(homeSearch.query).description}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="mt-3 text-sm font-medium text-neutral-800">
                        Sin eventos este día
                      </p>
                      <p className="mt-1 text-xs text-neutral-500">
                        Elige otra fecha en el calendario o crea un compromiso nuevo.
                      </p>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="mt-4 rounded-full bg-brand-primary px-5 py-2.5 text-xs font-semibold text-white hover:bg-brand-dark"
                  >
                    Crear evento
                  </button>
                </div>
              ) : (
                <div className="mx-auto max-w-2xl space-y-3">
                  {listedDayEvents.map((event) => (
                    <button
                      key={event.id}
                      type="button"
                      onClick={() => openDayEvent(event.id)}
                      className="flex w-full gap-3 rounded-2xl border border-[#E7DDF2] bg-white p-4 text-left shadow-sm transition-shadow hover:shadow-md"
                    >
                      <span
                        className="mt-0.5 h-12 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: event.color }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-neutral-900">
                            {event.title}
                          </p>
                          {event.source !== 'beeapp' ? (
                            <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-600">
                              {SOURCE_LABELS[event.source]}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1.5 flex flex-wrap items-center gap-1 text-xs capitalize text-neutral-600">
                          <CalendarDays className="h-3.5 w-3.5 shrink-0 text-brand-primary" />
                          <span>{formatEventDate(event) ?? formatSelectedDate(selectedDate)}</span>
                        </p>
                        <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-neutral-600">
                          <Clock3 className="h-3.5 w-3.5 shrink-0 text-brand-primary" />
                          <span>{formatEventTime(event)}</span>
                          {getDurationLabel(event) ? (
                            <>
                              <span className="text-neutral-300">·</span>
                              <span>{getDurationLabel(event)}</span>
                            </>
                          ) : null}
                        </p>
                        {event.location_name ? (
                          <p className="mt-1 flex items-center gap-1 text-xs text-neutral-500">
                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{event.location_name}</span>
                          </p>
                        ) : null}
                        <p className="mt-2 text-[11px] font-medium text-brand-primary">
                          Ver detalle →
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </main>

      {eventModalOpen ? (
        <CalendarEventModal
          event={editingEvent}
          calendars={calendars.filter(
            (calendar) => !calendar.is_archived,
          )}
          initialValues={
            editingEvent
              ? getEventFormValues(editingEvent)
              : getInitialEventForm(
                selectedDate,
                defaultCalendar?.id || '',
                preferences,
              )
          }
          conflicts={conflicts}
          saving={saving}
          onClose={() => {
            if (!saving) {
              setEventModalOpen(false);
              setEditingEvent(null);
              setConflicts([]);
            }
          }}
          onSave={handleSaveEvent}
        />
      ) : null}

      <ExternalCalendarsModal
        isOpen={externalModalOpen}
        onClose={() => setExternalModalOpen(false)}
        onUpdated={() => {
          void loadCalendar(true);
        }}
      />
    </div>
  );
}


function CalendarEventPanel({
  event,
  calendars,
  currentUserId,
  saving,
  onBack,
  onEdit,
  onDuplicate,
  onDelete,
  onRsvp,
}: {
  event: CalendarEvent;
  calendars: Calendar[];
  currentUserId?: string | null;
  saving: boolean;
  onBack: () => void;
  onEdit: () => void;
  onDuplicate?: () => void;
  onDelete: () => void;
  onRsvp: (
    responseStatus: 'accepted' | 'declined',
  ) => void;
}) {
  const [copiedLink, setCopiedLink] = useState(false);
  const meetingUrl = getMeetingUrl(event);
  const canEdit = event.can_edit !== false;

  const canDelete = event.can_delete !== false;

  const attendeeCount = event.attendees?.filter(
    (attendee) => attendee.response_status !== 'removed',
  ).length || 0;

  const organizerName = organizerLabel(event, currentUserId);
  const eventDateLabel = formatEventDate(event);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-white">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-neutral-100 bg-white px-5 py-3">
        <button
          type="button"
          onClick={onBack}
          className="rounded-full p-1.5 text-neutral-600 transition-colors hover:bg-neutral-100"
          title="Volver"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <h2 className="truncate px-4 text-sm font-semibold text-neutral-900">
          Detalle del evento
        </h2>

        <div className="flex items-center gap-1">
          {onDuplicate ? (
            <button
              type="button"
              onClick={onDuplicate}
              disabled={saving}
              className="rounded-lg p-1.5 text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 disabled:opacity-50"
              title="Duplicar evento"
            >
              <Copy className="h-4 w-4" />
            </button>
          ) : null}

          {canEdit ? (
            <button
              type="button"
              onClick={onEdit}
              disabled={saving}
              className="rounded-lg p-1.5 text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 disabled:opacity-50"
              title="Editar evento"
            >
              <Edit3 className="h-4 w-4" />
            </button>
          ) : null}

          {canDelete ? (
            <button
              type="button"
              onClick={onDelete}
              disabled={saving}
              className="rounded-lg p-1.5 text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
              title="Eliminar evento"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </header>

      <div className="h-0 min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-6 pb-6 [scrollbar-gutter:stable]">
        <div className="flex items-start gap-3 border-b border-neutral-100 pb-5">
          <span
            className="mt-1 h-11 w-1.5 shrink-0 rounded-full"
            style={{
              backgroundColor: event.color,
            }}
          />

          <div className="min-w-0">
            <h1 className="break-words text-lg font-semibold text-neutral-900">
              {event.title}
            </h1>

            <div className="mt-2 space-y-1.5 text-xs text-neutral-600">
              {eventDateLabel ? (
                <p className="flex items-start gap-1.5 capitalize">
                  <CalendarDays className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-primary" />
                  <span>{eventDateLabel}</span>
                </p>
              ) : null}

              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <Clock3 className="h-3.5 w-3.5 shrink-0 text-brand-primary" />
                  {formatEventTime(event)}
                </span>

                {getDurationLabel(event) ? (
                  <span className="text-neutral-500">
                    {getDurationLabel(event)}
                  </span>
                ) : null}
              </p>
            </div>
          </div>
        </div>

        {event.current_user_attendee ? (
          <section className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4">
            <p className="text-xs font-semibold text-neutral-800">
              ¿Asistirás a este evento?
            </p>

            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => onRsvp('accepted')}
                disabled={saving}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors disabled:opacity-50 ${
                  event.current_user_response === 'accepted'
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                Aceptar
              </button>

              <button
                type="button"
                onClick={() => onRsvp('declined')}
                disabled={saving}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors disabled:opacity-50 ${
                  event.current_user_response === 'declined'
                    ? 'border-red-600 bg-red-600 text-white'
                    : 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                }`}
              >
                <X className="h-4 w-4" />
                Rechazar
              </button>
            </div>
          </section>
        ) : null}

        {meetingUrl ? (
          <section className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-brand-primary">
                <Video className="h-4 w-4" />
                Videollamada
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(meetingUrl);
                  setCopiedLink(true);
                  window.setTimeout(() => setCopiedLink(false), 2000);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-neutral-700 border border-neutral-200 hover:bg-neutral-100"
              >
                <Copy className="h-3 w-3" />
                <span>{copiedLink ? 'Copiado' : 'Copiar enlace'}</span>
              </button>
            </div>

            <p className="mt-2 break-all text-xs text-neutral-600">
              {meetingUrl}
            </p>

            <a
              href={meetingUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-primary text-xs font-semibold text-white transition-colors hover:bg-brand-dark"
            >
              Unirse a la reunión
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </section>
        ) : null}

        {event.recurrence ? (
          <section className="flex items-center gap-2 rounded-2xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-xs text-neutral-700">
            <Repeat className="h-4 w-4 shrink-0 text-brand-primary" />
            <span>
              Evento recurrente ({event.recurrence.frequency})
            </span>
          </section>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <section className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
              Calendario
            </p>

            <p className="text-xs text-neutral-800">
              {calendarDisplayName(calendars, event)}
            </p>
          </section>

          <section className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
              Tipo
            </p>

            <p className="text-xs text-neutral-800">
              {eventKindLabel(event)}
            </p>
          </section>

          {event.location_name || event.location_address ? (
            <section className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Ubicación
              </p>

              <div className="flex items-start gap-1.5 text-xs text-neutral-800">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-neutral-400" />
                <span>
                  {event.location_name}
                  {event.location_name && event.location_address ? <br /> : null}
                  {event.location_address}
                </span>
              </div>
            </section>
          ) : null}

          <section className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
              Organizador
            </p>

            <p className="text-xs text-neutral-800">
              {organizerName}
            </p>
          </section>
        </div>

        {event.description ? (
          <section className="border-t border-neutral-100 pt-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
              Descripción
            </p>

            <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-neutral-700">
              {event.description}
            </p>
          </section>
        ) : null}

        {attendeeCount > 0 ? (
          <section className="border-t border-neutral-100 pt-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-800">
              <Users className="h-4 w-4 text-neutral-500" />
              Participantes ({attendeeCount})
            </div>

            <div className="mt-3 space-y-2">
              {event.attendees?.filter(
                (attendee) =>
                  attendee.response_status !== 'removed',
              ).map((attendee) => {
                const label = attendee.is_organizer
                  ? 'Organizador'
                  : attendee.response_status === 'accepted'
                    ? 'Aceptó'
                    : attendee.response_status === 'declined'
                      ? 'Rechazó'
                      : 'Pendiente';

                const displayName = attendeeLabel(attendee, currentUserId);

                return (
                  <div
                    key={attendee.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-neutral-100 bg-neutral-50 p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-primary/10 text-[10px] font-semibold text-brand-primary">
                        {getInitials(displayName)}
                      </span>

                      <span className="truncate text-xs text-neutral-800">
                        {displayName}
                      </span>
                    </div>

                    <span className="shrink-0 text-[10px] text-neutral-500">
                      {label}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function CalendarEventModal({
  event,
  calendars,
  initialValues,
  conflicts,
  saving,
  onClose,
  onSave,
}: {
  event: CalendarEvent | null;
  calendars: Calendar[];
  initialValues: EventFormValues;
  conflicts: CalendarConflict[];
  saving: boolean;
  onClose: () => void;
  onSave: (
    values: EventFormValues,
  ) => Promise<void>;
}) {
  const [values, setValues] = useState<EventFormValues>(
    initialValues,
  );

  const [errorMessage, setErrorMessage] =
    useState<string | null>(null);
  const [userQuery, setUserQuery] = useState('');
  const [userResults, setUserResults] = useState<CalendarUserSearchResult[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    (event?.attendees || []).forEach((att) => {
      if (att.attendee_user_id && !att.is_organizer) {
        map[att.attendee_user_id] = personName(att, 'Participante');
      }
    });
    return map;
  });

  useEffect(() => {
    const q = userQuery.trim();
    if (q.length < 2) {
      setUserResults([]);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      void searchCurrentWebCalendarUsers(q, 10)
        .then((res) => setUserResults(res.users || []))
        .catch(() => setUserResults([]));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [userQuery]);

  const updateValue = <Key extends keyof EventFormValues>(
    key: Key,
    value: EventFormValues[Key],
  ) => {
    setValues((current) => ({
      ...current,
      [key]: value,
    }));
  };

  const handleSubmit = async (
    submitEvent: FormEvent,
  ) => {
    submitEvent.preventDefault();

    try {
      setErrorMessage(null);

      await onSave(values);
    } catch (error) {
      setErrorMessage(
        getErrorMessage(
          error,
          'No fue posible guardar el evento.',
        ),
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Cerrar"
        onClick={onClose}
        disabled={saving}
        className="fixed inset-0 bg-black/60 backdrop-blur-sm"
      />

      <form
        onSubmit={(submitEvent) => {
          void handleSubmit(submitEvent);
        }}
        className="relative z-10 flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-neutral-100 bg-white shadow-xl"
      >
        <header className="flex items-center justify-between gap-2 border-b border-neutral-100 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-neutral-900">
              {event
                ? 'Editar evento'
                : 'Nuevo evento'}
            </h2>

            <p className="mt-1 text-xs text-neutral-500">
              Agrega un compromiso a tu agenda.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="shrink-0 rounded-full p-1.5 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-700 disabled:opacity-50"
            title="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {errorMessage ? (
            <div className="flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 px-3 py-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <p className="text-xs text-red-700">
                {errorMessage}
              </p>
            </div>
          ) : null}

          {conflicts.length > 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
              <p className="text-xs font-semibold text-amber-800">
                Hay {conflicts.length} posible(s) conflicto(s).
              </p>

              <p className="mt-1 text-[11px] text-amber-700">
                Puedes guardar el evento, pero revisa que no se
                cruce con otro compromiso.
              </p>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-700">
              Calendario *
            </label>

            <select
              value={values.calendarId}
              disabled={saving || Boolean(event)}
              onChange={(inputEvent) => {
                updateValue(
                  'calendarId',
                  inputEvent.target.value,
                );
              }}
              className="h-10 w-full rounded-xl border border-neutral-200 bg-white px-3 text-xs text-neutral-800 outline-none focus:border-brand-primary disabled:bg-neutral-100"
            >
              <option value="">
                Selecciona un calendario
              </option>

              {calendars.map((calendar) => (
                <option
                  key={calendar.id}
                  value={calendar.id}
                >
                  {readableText(
                    calendar.name,
                    calendar.is_default ? 'Mi agenda' : 'Agenda',
                  )}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-700">
              Título *
            </label>

            <input
              autoFocus
              value={values.title}
              required
              disabled={saving}
              onChange={(inputEvent) => {
                updateValue(
                  'title',
                  inputEvent.target.value,
                );
              }}
              placeholder="Ej. Reunión de equipo"
              className="h-11 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 text-sm text-neutral-900 outline-none transition-colors focus:border-brand-primary focus:bg-white disabled:opacity-50"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-semibold text-neutral-700">
                Tipo
              </label>

              <select
                value={values.eventKind}
                disabled={saving}
                onChange={(inputEvent) => {
                  updateValue(
                    'eventKind',
                    inputEvent.target.value as CalendarEventKind,
                  );
                }}
                className="h-10 w-full rounded-xl border border-neutral-200 bg-white px-3 text-xs text-neutral-800 outline-none focus:border-brand-primary disabled:opacity-50"
              >
                <option value="in_person">
                  Presencial
                </option>
                <option value="virtual">
                  Virtual
                </option>
                <option value="hybrid">
                  Híbrido
                </option>
              </select>
            </div>

            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-semibold text-neutral-700">
                Color
              </label>

              <div className="flex min-h-10 flex-wrap items-center gap-2 rounded-xl border border-neutral-200 px-2.5 py-2">
                {CALENDAR_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() =>
                      updateValue('color', color)
                    }
                    disabled={saving}
                    className={`h-5 w-5 rounded-full transition-transform disabled:opacity-50 ${
                      values.color === color
                        ? 'scale-110 ring-2 ring-neutral-800 ring-offset-2'
                        : ''
                    }`}
                    style={{
                      backgroundColor: color,
                    }}
                    title={`Seleccionar color ${color}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5">
            <div>
              <p className="text-xs font-semibold text-neutral-700">
                Todo el día
              </p>

              <p className="mt-0.5 text-[11px] text-neutral-500">
                No mostrará una hora específica.
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                updateValue(
                  'isAllDay',
                  !values.isAllDay,
                )
              }
              disabled={saving}
              className={`relative h-6 w-10 rounded-full p-0.5 transition-colors disabled:opacity-50 ${
                values.isAllDay
                  ? 'bg-brand-primary'
                  : 'bg-neutral-300'
              }`}
              aria-label="Cambiar evento de todo el día"
            >
              <span
                className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                  values.isAllDay
                    ? 'translate-x-4'
                    : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-semibold text-neutral-700">
                Inicio *
              </label>

              <input
                type="date"
                value={values.startDate}
                required
                disabled={saving}
                onChange={(inputEvent) => {
                  updateValue(
                    'startDate',
                    inputEvent.target.value,
                  );
                }}
                className="h-10 w-full rounded-xl border border-neutral-200 px-3 text-xs outline-none focus:border-brand-primary disabled:opacity-50"
              />

              {!values.isAllDay ? (
                <input
                  type="time"
                  value={values.startTime}
                  required
                  disabled={saving}
                  onChange={(inputEvent) => {
                    updateValue(
                      'startTime',
                      inputEvent.target.value,
                    );
                  }}
                  className="h-10 w-full rounded-xl border border-neutral-200 px-3 text-xs outline-none focus:border-brand-primary disabled:opacity-50"
                />
              ) : null}
            </div>

            <div className="min-w-0 space-y-1.5">
              <label className="text-xs font-semibold text-neutral-700">
                Finalización *
              </label>

              <input
                type="date"
                value={values.endDate}
                required
                disabled={saving}
                onChange={(inputEvent) => {
                  updateValue(
                    'endDate',
                    inputEvent.target.value,
                  );
                }}
                className="h-10 w-full rounded-xl border border-neutral-200 px-3 text-xs outline-none focus:border-brand-primary disabled:opacity-50"
              />

              {!values.isAllDay ? (
                <input
                  type="time"
                  value={values.endTime}
                  required
                  disabled={saving}
                  onChange={(inputEvent) => {
                    updateValue(
                      'endTime',
                      inputEvent.target.value,
                    );
                  }}
                  className="h-10 w-full rounded-xl border border-neutral-200 px-3 text-xs outline-none focus:border-brand-primary disabled:opacity-50"
                />
              ) : null}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-700">
              Ubicación
            </label>

            <input
              value={values.locationName}
              disabled={saving}
              onChange={(inputEvent) => {
                updateValue(
                  'locationName',
                  inputEvent.target.value,
                );
              }}
              placeholder="Ej. Sala de juntas o dirección"
              className="h-10 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 text-xs text-neutral-800 outline-none focus:border-brand-primary focus:bg-white disabled:opacity-50"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-700">
              Dirección
            </label>

            <input
              value={values.locationAddress}
              disabled={saving}
              onChange={(inputEvent) => {
                updateValue(
                  'locationAddress',
                  inputEvent.target.value,
                );
              }}
              placeholder="Ej. Bogotá, Colombia"
              className="h-10 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 text-xs text-neutral-800 outline-none focus:border-brand-primary focus:bg-white disabled:opacity-50"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-700">
              Enlace de videollamada
            </label>

            <input
              type="url"
              value={values.meetingUrl}
              disabled={saving}
              onChange={(inputEvent) => {
                updateValue(
                  'meetingUrl',
                  inputEvent.target.value,
                );
              }}
              placeholder="https://meet.google.com/..."
              className="h-10 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-3 text-xs text-neutral-800 outline-none focus:border-brand-primary focus:bg-white disabled:opacity-50"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-700">
              Descripción
            </label>

            <textarea
              value={values.description}
              rows={3}
              disabled={saving}
              onChange={(inputEvent) => {
                updateValue(
                  'description',
                  inputEvent.target.value,
                );
              }}
              placeholder="Información, objetivos o notas del evento."
              className="w-full resize-none rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5 text-xs text-neutral-800 outline-none focus:border-brand-primary focus:bg-white disabled:opacity-50"
            />
          </div>

          <div className="space-y-2 rounded-xl border border-neutral-200 bg-neutral-50/70 p-3">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700">
              <Users className="h-3.5 w-3.5 text-brand-primary" />
              <span>Asistentes</span>
            </label>
            <input
              type="text"
              value={userQuery}
              disabled={saving}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="Buscar usuario en Buddy por nombre o correo..."
              className="h-9 w-full rounded-xl border border-neutral-200 bg-white px-3 text-xs text-neutral-800 outline-none focus:border-brand-primary"
            />
            {userResults.length > 0 ? (
              <div className="max-h-36 divide-y divide-neutral-100 overflow-y-auto rounded-xl border border-neutral-200 bg-white">
                {userResults.map((u) => {
                  const fullName = [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email || 'Usuario';
                  const already = values.attendeeIds.includes(u.user_id);
                  return (
                    <button
                      key={u.user_id}
                      type="button"
                      disabled={already}
                      onClick={() => {
                        if (!already) {
                          updateValue('attendeeIds', [...values.attendeeIds, u.user_id]);
                          setSelectedUsers((prev) => ({ ...prev, [u.user_id]: fullName }));
                        }
                        setUserQuery('');
                        setUserResults([]);
                      }}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-neutral-50 disabled:opacity-50"
                    >
                      <span className="truncate font-medium text-neutral-800">{fullName}</span>
                      <span className="text-[11px] font-semibold text-brand-primary">
                        {already ? 'Agregado' : '+ Agregar'}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
            {values.attendeeIds.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {values.attendeeIds.map((uid) => (
                  <span
                    key={uid}
                    className="inline-flex items-center gap-1 rounded-full border border-brand-primary/20 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-700"
                  >
                    <span>{selectedUsers[uid] || 'Participante'}</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateValue(
                          'attendeeIds',
                          values.attendeeIds.filter((id) => id !== uid),
                        )
                      }
                      className="text-neutral-400 hover:text-red-600"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <div className="space-y-2 rounded-xl border border-neutral-200 bg-neutral-50/70 p-3">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-neutral-700">
              <Bell className="h-3.5 w-3.5 text-brand-primary" />
              <span>Recordatorios</span>
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { mins: 10, label: '10 min antes' },
                { mins: 30, label: '30 min antes' },
                { mins: 60, label: '1 hora antes' },
                { mins: 1440, label: '1 día antes' },
              ].map((opt) => {
                const active = values.reminderMinutes.includes(opt.mins);
                return (
                  <button
                    key={opt.mins}
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      const next = active
                        ? values.reminderMinutes.filter((m) => m !== opt.mins)
                        : [...values.reminderMinutes, opt.mins];
                      updateValue('reminderMinutes', next);
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'bg-brand-primary text-white'
                        : 'border border-neutral-200 bg-white text-neutral-600 hover:border-brand-primary'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5">
            <div>
              <p className="text-xs font-semibold text-neutral-700">
                Notificaciones
              </p>

              <p className="mt-0.5 text-[11px] text-neutral-500">
                Habilita recordatorios para este evento.
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                updateValue(
                  'notificationsEnabled',
                  !values.notificationsEnabled,
                )
              }
              disabled={saving}
              className={`relative h-6 w-10 rounded-full p-0.5 transition-colors disabled:opacity-50 ${
                values.notificationsEnabled
                  ? 'bg-brand-primary'
                  : 'bg-neutral-300'
              }`}
              aria-label="Cambiar notificaciones del evento"
            >
              <span
                className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                  values.notificationsEnabled
                    ? 'translate-x-4'
                    : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <footer className="flex gap-3 border-t border-neutral-100 p-5">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-10 flex-1 rounded-full border border-neutral-200 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-50 disabled:opacity-50"
          >
            Cancelar
          </button>

          <button
            type="submit"
            disabled={
              saving
              || !values.title.trim()
              || !values.calendarId
            }
            className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-brand-primary text-xs font-semibold text-white transition-colors hover:bg-brand-dark disabled:bg-neutral-300"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Guardando...
              </>
            ) : (
              event
                ? 'Guardar cambios'
                : 'Crear evento'
            )}
          </button>
        </footer>
      </form>
    </div>
  );
}