import {
  getCalendarReminderOptions,
  getCommunityCategoryLabels,
  getLandingHero,
  getLegalContent,
  getMobileAppDownloadUrl,
  getNoteCategoryPalette,
  getRegistrationCountries,
  getSupportConfig,
  type CalendarReminderOption,
  type LandingHero,
  type NoteCategoryPalette,
  type RegistrationCountry,
  type SupportFaqItem,
} from '@beeapp/api-client';
import { publishedPrivacy } from './publishedPrivacy';
import { publishedTerms } from './publishedTerms';

export type { RegistrationCountry, SupportFaqItem, CalendarReminderOption, LandingHero, NoteCategoryPalette };

let countriesPromise: Promise<RegistrationCountry[]> | null = null;
let supportPromise: ReturnType<typeof getSupportConfig> | null = null;
let legalPromise: ReturnType<typeof getLegalContent> | null = null;
let palettePromise: Promise<NoteCategoryPalette> | null = null;
let communityLabelsPromise: Promise<string[]> | null = null;
let reminderPromise: Promise<CalendarReminderOption[]> | null = null;
let heroPromise: Promise<LandingHero | null> | null = null;
let mobileUrlPromise: Promise<string> | null = null;

function resolveLegalDocument(value: string, title: string, fallback: string): string {
  const text = value.trim();
  const placeholder = `${title} de Buddy AI. Consulte el panel de administración para el texto completo.`;
  return text && text.replace(/\s+/g, ' ').toLowerCase() !== placeholder.toLowerCase()
    ? text
    : fallback;
}

export function loadRegistrationCountries(): Promise<RegistrationCountry[]> {
  if (!countriesPromise) {
    countriesPromise = getRegistrationCountries().catch(() => []);
  }
  return countriesPromise;
}

export function loadSupportConfig() {
  if (!supportPromise) {
    supportPromise = getSupportConfig().catch(() => ({
      faq: [],
      email: '',
      phone: '',
      whatsapp: '',
      supportUrl: '',
      supportChannel: '',
    }));
  }
  return supportPromise;
}

export function loadLegalContent(options?: { fresh?: boolean }) {
  if (options?.fresh) {
    legalPromise = null;
  }
  if (!legalPromise) {
    legalPromise = getLegalContent()
      .then(({ terms, privacy }) => ({
        terms: resolveLegalDocument(terms, 'Términos y condiciones', publishedTerms),
        privacy: resolveLegalDocument(privacy, 'Política de privacidad', publishedPrivacy),
      }))
      .catch(() => ({ terms: publishedTerms, privacy: publishedPrivacy }));
  }
  return legalPromise;
}

export function loadNoteCategoryPalette(): Promise<NoteCategoryPalette> {
  if (!palettePromise) {
    palettePromise = getNoteCategoryPalette().catch(() => ({
      iconKeys: [],
      colors: [],
      fixedCategories: [],
    }));
  }
  return palettePromise;
}

export function loadCommunityCategoryLabels(): Promise<string[]> {
  if (!communityLabelsPromise) {
    communityLabelsPromise = getCommunityCategoryLabels().catch(() => []);
  }
  return communityLabelsPromise;
}

export function loadCalendarReminderOptions(): Promise<CalendarReminderOption[]> {
  if (!reminderPromise) {
    reminderPromise = getCalendarReminderOptions().catch(() => []);
  }
  return reminderPromise;
}

export function loadLandingHero(): Promise<LandingHero | null> {
  if (!heroPromise) {
    heroPromise = getLandingHero().catch(() => null);
  }
  return heroPromise;
}

export function loadMobileAppDownloadUrl(): Promise<string> {
  if (!mobileUrlPromise) {
    mobileUrlPromise = getMobileAppDownloadUrl().catch(() => '');
  }
  return mobileUrlPromise;
}
