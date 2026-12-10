// Site text in four languages. English is the source (lang/en.ts); TypeScript makes sure every language has every key.
import { en, type Dict } from './lang/en';
import { fr } from './lang/fr';
import { ru } from './lang/ru';
import { uk } from './lang/uk';

export type Lang = 'en' | 'uk' | 'ru' | 'fr';
export const LANGS: { code: Lang; name: string; short: string; locale: string }[] = [
  { code: 'en', name: 'English', short: 'EN', locale: 'en-CA' },
  { code: 'uk', name: 'Українська', short: 'UA', locale: 'uk-UA' },
  { code: 'ru', name: 'Русский', short: 'RU', locale: 'ru-RU' },
  { code: 'fr', name: 'Français', short: 'FR', locale: 'fr-CA' },
];
export const isLang = (s: unknown): s is Lang => LANGS.some((l) => l.code === s);
export const localeOf = (l: Lang) => LANGS.find((x) => x.code === l)!.locale;

const DICTS: Record<Lang, Dict> = { en, uk, ru, fr };

type StringKey = { [K in keyof Dict]: Dict[K] extends string ? K : never }[keyof Dict];
export type Key = StringKey;

export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  const s = (DICTS[lang][key] ?? en[key]) as string;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Lists and Q&A pairs (plan perks, FAQ). */
export function list<K extends keyof Dict>(lang: Lang, key: K): Dict[K] {
  return DICTS[lang][key] ?? en[key];
}

// ---------------------------------------------------------------- server error codes → text

const ERR: Record<Lang, Record<string, string>> = {
  en: {
    booking_location: 'Choose the address.', logo_type: 'Use a PNG, JPG or WebP picture.', logo_too_big: 'The picture is too big.', logo_empty: 'Choose a picture.', payload_too_large: 'The file is too big.',
    booking_lang: 'Choose one of the languages this partner speaks.', booking_three_days: 'Choose three different days.', booking_dates: 'Choose days from tomorrow to 60 days ahead.', booking_open: 'You already have a request waiting at this partner.', booking_too_many: 'Too many requests are waiting. Wait for partners to call you back.', booking_choose: 'Pick the day you agreed on.',
    phone_taken: 'This phone already has an account.', bad_phone: 'Enter a Canadian mobile number, 10 digits.', until_required: 'Choose until when the membership is valid.', date_past: 'Choose a date in the future.', stripe_dates: 'This member pays by card: the date follows their Stripe payments.',
    plan_unavailable: 'This plan is not offered.',
    car_change_too_soon: 'You can change your car once every 6 months. Write to us if it is urgent.',
    guest_not_in_plan: 'Guest visits come with the Standard plan.',
    guest_used: 'You have already given a guest visit this month.',
    guest_is_member: 'The guest must be someone else.',
    network: 'No connection to the server. Check your internet and try again.',
    invalid_phone: 'Enter a 10-digit Canadian or US number.',
    invalid_code: 'The code is wrong or has expired.',
    too_many_requests: 'Too many attempts. Wait a few minutes.',
    already_member: 'You already have a membership: change the plan in your account.',
    profile_incomplete: 'Add your full name first.',
    terms_not_accepted: 'Accept the membership terms first.',
    no_membership: 'You have no active membership.',
    already_applied: 'We already have your application. We will call you.',
    validation_failed: 'Check the highlighted fields.',
    partner_inactive: 'This partner is not active yet.',
    forbidden: 'You do not have access to this.',
    unauthorized: 'Sign in again.',
    not_found: 'Not found.',
    payment_service_error: 'The payment service did not respond. Try again in a few minutes.',
    sms_service_error: 'We could not send the SMS. Try again in a few minutes.',
    email_service_error: 'We could not send the email. Try again in a few minutes.',
    internal_error: 'Something went wrong on our side. Try again in a few minutes.',
  },
  uk: {
    booking_location: 'Оберіть адресу.', logo_type: 'Потрібне зображення PNG, JPG або WebP.', logo_too_big: 'Зображення завелике.', logo_empty: 'Оберіть зображення.', payload_too_large: 'Файл завеликий.',
    booking_lang: 'Оберіть одну з мов, якими говорить партнер.', booking_three_days: 'Оберіть три різні дні.', booking_dates: 'Оберіть дні від завтра до 60 днів наперед.', booking_open: 'У вас уже є заявка до цього партнера.', booking_too_many: 'Забагато заявок чекають. Дочекайтеся дзвінків партнерів.', booking_choose: 'Позначте узгоджений день.',
    phone_taken: 'Цей телефон уже має акаунт.', bad_phone: 'Введіть канадський мобільний номер, 10 цифр.', until_required: 'Вкажіть, до якої дати діє членство.', date_past: 'Оберіть дату в майбутньому.', stripe_dates: 'Учасник платить карткою: дата залежить від оплат у Stripe.',
    plan_unavailable: 'Цей тариф недоступний.',
    car_change_too_soon: 'Змінити машину можна раз на 6 місяців. Якщо терміново — напишіть нам.',
    guest_not_in_plan: 'Гостьові візити доступні на тарифі Стандарт.',
    guest_used: 'Цього місяця ви вже передали гостьовий візит.',
    guest_is_member: 'Гостем має бути інша людина.',
    network: 'Немає зв’язку із сервером. Перевірте інтернет і спробуйте ще раз.',
    invalid_phone: 'Введіть 10-значний номер Канади або США.',
    invalid_code: 'Код неправильний або застарів.',
    too_many_requests: 'Забагато спроб. Зачекайте кілька хвилин.',
    already_member: 'У вас уже є членство: змініть тариф у кабінеті.',
    profile_incomplete: 'Спершу вкажіть повне ім’я.',
    terms_not_accepted: 'Спершу прийміть умови членства.',
    no_membership: 'У вас немає активного членства.',
    already_applied: 'Ваша заявка вже в нас. Ми зателефонуємо.',
    validation_failed: 'Перевірте виділені поля.',
    partner_inactive: 'Цей партнер ще не активний.',
    forbidden: 'У вас немає доступу.',
    unauthorized: 'Увійдіть знову.',
    not_found: 'Не знайдено.',
    payment_service_error: 'Платіжний сервіс не відповів. Спробуйте за кілька хвилин.',
    sms_service_error: 'Не вдалося надіслати SMS. Спробуйте за кілька хвилин.',
    email_service_error: 'Не вдалося надіслати лист. Спробуйте за кілька хвилин.',
    internal_error: 'Щось пішло не так на нашому боці. Спробуйте за кілька хвилин.',
  },
  ru: {
    booking_location: 'Выберите адрес.', logo_type: 'Нужна картинка PNG, JPG или WebP.', logo_too_big: 'Картинка слишком большая.', logo_empty: 'Выберите картинку.', payload_too_large: 'Файл слишком большой.',
    booking_lang: 'Выберите один из языков, на которых говорит партнёр.', booking_three_days: 'Выберите три разных дня.', booking_dates: 'Выберите дни с завтрашнего до 60 дней вперёд.', booking_open: 'У вас уже есть заявка к этому партнёру.', booking_too_many: 'Слишком много заявок ждут ответа. Дождитесь звонков партнёров.', booking_choose: 'Отметьте согласованный день.',
    phone_taken: 'На этот телефон уже есть аккаунт.', bad_phone: 'Введите канадский мобильный номер, 10 цифр.', until_required: 'Укажите, до какой даты действует членство.', date_past: 'Выберите дату в будущем.', stripe_dates: 'Участник платит картой: дата зависит от оплат в Stripe.',
    plan_unavailable: 'Этот тариф недоступен.',
    car_change_too_soon: 'Сменить машину можно раз в 6 месяцев. Если срочно — напишите нам.',
    guest_not_in_plan: 'Гостевые визиты доступны на тарифе Стандарт.',
    guest_used: 'В этом месяце вы уже передали гостевой визит.',
    guest_is_member: 'Гостем должен быть другой человек.',
    network: 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.',
    invalid_phone: 'Введите 10-значный номер Канады или США.',
    invalid_code: 'Код неверный или устарел.',
    too_many_requests: 'Слишком много попыток. Подождите несколько минут.',
    already_member: 'У вас уже есть членство: смените тариф в кабинете.',
    profile_incomplete: 'Сначала укажите полное имя.',
    terms_not_accepted: 'Сначала примите условия членства.',
    no_membership: 'У вас нет активного членства.',
    already_applied: 'Ваша заявка уже у нас. Мы позвоним.',
    validation_failed: 'Проверьте выделенные поля.',
    partner_inactive: 'Этот партнёр ещё не активен.',
    forbidden: 'У вас нет доступа.',
    unauthorized: 'Войдите снова.',
    not_found: 'Не найдено.',
    payment_service_error: 'Платёжный сервис не ответил. Попробуйте через несколько минут.',
    sms_service_error: 'Не удалось отправить SMS. Попробуйте через несколько минут.',
    email_service_error: 'Не удалось отправить письмо. Попробуйте через несколько минут.',
    internal_error: 'Что-то пошло не так на нашей стороне. Попробуйте через несколько минут.',
  },
  fr: {
    booking_location: 'Choisissez l’adresse.', logo_type: 'Utilisez une image PNG, JPG ou WebP.', logo_too_big: 'L’image est trop grande.', logo_empty: 'Choisissez une image.', payload_too_large: 'Le fichier est trop gros.',
    booking_lang: 'Choisissez une des langues parlées par ce partenaire.', booking_three_days: 'Choisissez trois jours différents.', booking_dates: 'Choisissez des jours de demain à 60 jours.', booking_open: 'Vous avez déjà une demande en attente chez ce partenaire.', booking_too_many: 'Trop de demandes en attente. Attendez les appels des partenaires.', booking_choose: 'Indiquez le jour convenu.',
    phone_taken: 'Ce numéro a déjà un compte.', bad_phone: 'Entrez un numéro de cellulaire canadien, 10 chiffres.', until_required: 'Choisissez jusqu’à quand l’adhésion est valide.', date_past: 'Choisissez une date future.', stripe_dates: 'Ce membre paie par carte : la date suit ses paiements Stripe.',
    plan_unavailable: 'Ce forfait n’est pas offert.',
    car_change_too_soon: 'Vous pouvez changer d’auto une fois tous les 6 mois. Écrivez-nous si c’est urgent.',
    guest_not_in_plan: 'Les visites invitées viennent avec le forfait Standard.',
    guest_used: 'Vous avez déjà offert une visite invitée ce mois-ci.',
    guest_is_member: 'L’invité doit être une autre personne.',
    network: 'Pas de connexion au serveur. Vérifiez Internet et réessayez.',
    invalid_phone: 'Entrez un numéro canadien ou américain à 10 chiffres.',
    invalid_code: 'Le code est erroné ou expiré.',
    too_many_requests: 'Trop de tentatives. Attendez quelques minutes.',
    already_member: 'Vous avez déjà un abonnement : changez de forfait dans votre compte.',
    profile_incomplete: 'Ajoutez d’abord votre nom complet.',
    terms_not_accepted: 'Acceptez d’abord les conditions.',
    no_membership: 'Vous n’avez pas d’abonnement actif.',
    already_applied: 'Nous avons déjà votre demande. Nous vous appellerons.',
    validation_failed: 'Vérifiez les champs en surbrillance.',
    partner_inactive: 'Ce partenaire n’est pas encore actif.',
    forbidden: 'Vous n’avez pas accès à ceci.',
    unauthorized: 'Reconnectez-vous.',
    not_found: 'Introuvable.',
    payment_service_error: 'Le service de paiement n’a pas répondu. Réessayez dans quelques minutes.',
    sms_service_error: 'Impossible d’envoyer le SMS. Réessayez dans quelques minutes.',
    email_service_error: 'Impossible d’envoyer le courriel. Réessayez dans quelques minutes.',
    internal_error: 'Un problème est survenu de notre côté. Réessayez dans quelques minutes.',
  },
};

export function errorText(lang: Lang, e: unknown): string {
  const code = (e as { code?: string })?.code;
  return (code && (ERR[lang][code] ?? ERR.en[code])) || (e instanceof Error && e.message) || ERR[lang].internal_error!;
}
