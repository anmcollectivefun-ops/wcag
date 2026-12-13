# ANM WCAG – wdrożenie kont
1. Prywatny PostgreSQL 17, baza anm_wcag. Uruchom migrację database/migrations/001_accounts.sql jako właściciel bazy. Konto aplikacji powinno mieć tylko niezbędne DML i USAGE dla dwóch schematów; bez DDL i bez dostępu publicznego.
2. W Coolify zbuduj backend z katalogu backend i Dockerfile. Ustaw sekrety z .env.example. Nie publikuj bazy. Ustaw prawdziwe SMTP i HTTPS.
3. Reverse proxy musi przekazywać /api/* na backend w tej samej domenie co interfejs. Linki mailowe wymagają strony /konto/ z obsługą fragmentu verify/reset; interfejs nie jest jeszcze częścią tego commitu.
4. Pierwszego Super Admina utwórz przez zweryfikowane konto, następnie operator bazy podnosi rolę wybranego UUID w kontrolowanej sesji SQL. Nigdy przez publiczną rejestrację.
5. Przed produkcją: testy integracyjne na PostgreSQL, test wysyłki SMTP, limity per konto i IP za proxy (obecny limit jest lokalny), walidacja izolacji organizacji, test CSRF i cookies. Nie ustawiaj trust proxy bez zweryfikowania topologii proxy.
Backend używa NestJS i parametryzowanego SQL przez pg; Prisma pozostaje do wdrożenia. Endpointy: GET /api/health, POST /api/auth/register, login, logout, forgot, resend, verify, reset; GET /api/auth/me, /api/websites, /api/admin/summary. Nie ma jeszcze płatności ani skanera.
