# ANM WCAG — fundament bazy danych
Niezależna baza PostgreSQL 17: anm_wcag. Bez Supabase. Etap 1: SQL, nie gotowy system logowania.
## Instalacja
W Coolify utwórz prywatną instancję PostgreSQL 17 (lub osobną bazę na istniejącym prywatnym serwerze). Ustaw nazwę anm_wcag i silne hasło w sekretach. Nie publikuj portu 5432. Wykonaj plik migrations/001_accounts.sql jeden raz na pustej bazie przez psql z ON_ERROR_STOP=1. Nie używaj konta właściciela bazy jako konta aplikacji.
## Model
wcag_auth: konta, sesje, tokeny resetu i weryfikacji, dziennik zdarzeń.
wcag_core: organizacje, członkostwa i witryny indywidualne lub organizacyjne.
Role platformowe CLIENT / AUDITOR / SUPER_ADMIN są niezależne od ról organizacji ADMIN / MEMBER.
## Następny etap — wymagany przed publikacją
NestJS + Prisma, role DB o minimalnych uprawnieniach, kontrola dostępu do każdego zasobu po stronie API, testy izolacji organizacji; obecny SQL nie wdraża RLS ani autoryzacji API.
Hasła Argon2id, losowe tokeny sesji przechowywane wyłącznie jako skróty, cookies Secure HttpOnly SameSite, ochrona CSRF i ograniczanie prób logowania. Rejestracja zawsze CLIENT, potwierdzenie adresu przez SMTP, reset jednorazowy. Pierwszy SUPER_ADMIN tworzony przez kontrolowane narzędzie administracyjne, bez publicznego endpointu. Dziennik bez haseł i tokenów.
Następnie dostęp do raportów na koncie po zweryfikowanej płatności, niezależnie od kolejnych skanów.
Żadne sekrety nie należą do repozytorium. Obecna strona publiczna pozostaje bez zmian.
