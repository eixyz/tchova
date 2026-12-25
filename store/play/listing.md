# Tchova – Google Play listing

Everything to copy into Play Console. Images in this folder:
`icon-512.png`, `feature-graphic.png` (1024 × 500) and 7 phone screenshots in `en/`
(1080 × 2124, in display order). The screenshots use made-up people and chats from a
local test database, not real users.

App bundle: `android/app/build/outputs/bundle/release/app-release.aab`
(versionCode 1, versionName 1.0, signed with the upload key in `~/tchova-keys`,
push notifications included). Package name: `com.eloviada.tchova`.

> **Before submitting:** Play's user-generated content policy expects chat apps to let
> people **block** someone and **report** messages or people from inside the app.
> Tchova does not have that yet (admins can suspend and delete accounts, but users
> cannot report). Add block + report first, or the review may be rejected.

---

## App details

| Field | Value |
|---|---|
| App name | Tchova |
| Default language | English (United Kingdom) – en-GB |
| App or game | App |
| Free or paid | Free |
| Category | Communication |
| Contact email | info@eloviada.com |
| Website | https://tchova.eloviada.com |
| Privacy policy | https://tchova.eloviada.com/privacy |

---

## English (en-GB) – default

**App name** (max 30): `Tchova – Chat with friends`

**Short description** (max 80):
`Private, invite-only chat for you and your friends. Groups, photos and files.`

**Full description** (max 4000):

```
Tchova is a small, private chat app for you and your friends. Nobody can join without an invite from someone already inside, so your chats stay among people you know.

💬 CHATS AND GROUPS
• Real-time messages with the people you invite
• Groups for your family, your team or Saturday football
• Reply to a message, edit or delete what you sent
• See when friends are typing, online, or last seen
• Read ticks show when your message has been read

📷 PHOTOS AND FILES
• Send photos, documents and other files up to 10 MB
• Photos open right in the chat

🔔 NOTIFICATIONS
• Get notified about new messages, even when the app is closed
• Turn notifications off at any time in Settings

✉️ INVITE-ONLY
• Create invite codes and links for your friends
• Each code works for up to 5 people within 30 days
• Group admins add and remove members

🌙 YOUR WAY
• Light and dark mode
• Profile with your name, @username and photo

🛡️ PRIVATE BY DESIGN
• No ads, no tracking and no selling of data
• Delete your account and your data at any time in Settings

Tchova is made by Eloviada in Mozambique. For people aged 16 and over.
```

---

## Portuguese (pt-PT) – optional translation

The app itself is in English. Add this translation only if you want the store page in
Portuguese too (Play Console → Store listing → Manage translations).

**App name** (max 30): `Tchova – Conversa com amigos`

**Short description** (max 80):
`Conversa privada só por convite, para ti e os teus amigos. Grupos e fotos.`

**Full description**:

```
O Tchova é uma pequena app de conversa privada para ti e os teus amigos. Só entra quem recebe um convite de alguém que já lá está, por isso as conversas ficam entre pessoas que conheces.

💬 CONVERSAS E GRUPOS
• Mensagens em tempo real com as pessoas que convidas
• Grupos para a família, a equipa ou o futebol de sábado
• Responde a uma mensagem, edita ou apaga o que enviaste
• Vê quando os amigos estão a escrever, online ou a última vez que estiveram

📷 FOTOS E FICHEIROS
• Envia fotos, documentos e outros ficheiros até 10 MB

🔔 NOTIFICAÇÕES
• Recebe notificações de novas mensagens, mesmo com a app fechada

✉️ SÓ POR CONVITE
• Cria códigos e links de convite para os teus amigos
• Cada código serve até 5 pessoas durante 30 dias

🛡️ PRIVADO
• Sem publicidade, sem rastreamento e sem venda de dados
• Apaga a tua conta e os teus dados a qualquer momento nas Definições

A app está em inglês. Feito pela Eloviada em Moçambique. Para maiores de 16 anos.
```

---

## App access (App content → App access)

Tchova needs an account and sign-up needs an invite, so reviewers need a ready account:

- Choose **"All or some functionality is restricted"**.
- In Tchova (Settings → Invite friends) create an invite code, sign up on
  https://tchova.eloviada.com/login with a second email address you control, and
  confirm the email.
- Enter in Play Console: username = that email, password = its password, note:
  *"Sign in with email and password on the first screen. The account already has a
  chat with the developer so you can test messaging."* (Send it one message from your
  own account first.)
- Keep that account working; Play re-checks it with every update.

## Data safety (App content → Data safety)

- Does the app collect or share user data? **Yes**.
- Is all data encrypted in transit? **Yes** (HTTPS).
- Can users request deletion? **Yes**: in the app (Settings → Account → Delete account)
  and by email. **Account deletion URL**: `https://tchova.eloviada.com/privacy`
- Data shared with third parties: **No** (Supabase, Cloudflare, Resend and Firebase are
  service providers acting for us, which Play does not count as sharing).

| Data type | Collected | Optional | Purpose |
|---|---|---|---|
| Personal info → Name | Yes | No | App functionality, Account management |
| Personal info → Email address | Yes | No | Account management |
| Personal info → User IDs (username) | Yes | No | App functionality, Account management |
| Photos and videos → Photos (profile photo, photos sent in chats) | Yes | Yes | App functionality |
| Files and docs (files sent in chats) | Yes | Yes | App functionality |
| Messages → Other in-app messages | Yes | No | App functionality |
| App activity → Other actions (online status, last seen, read receipts) | Yes | No | App functionality |
| Device or other IDs (push token) | Yes | Yes | App functionality (notifications) |

Not collected: location, contacts, financial info, health, audio, browsing history.
No analytics, no ads SDK.

## Content rating (IARC questionnaire)

- Category: **Social / communication**.
- Violence, sexual content, profanity, drugs, gambling: **No** (the app itself has none).
- **Users can interact / exchange messages: Yes.** **Users can share content
  (photos, files): Yes.** Shares location: No. Digital purchases: No.
- Expect a rating around 12+/Teen because of user interaction.

## Target audience and other declarations

- Target age groups: **16–17** and **18 and over**. Do not select any group under 13.
- Sign-up says "By creating an account you confirm you are 16 or older", and the
  privacy notice says so.
- Ads: **No ads**.
- News, government, financial, health app: **No**.
- User-generated content: chats are private between invited members; admins can
  suspend and delete accounts (admin page). Report and block still to be added (see top).

## Before each update

Bump `versionCode` (and `versionName`) in `android/app/build.gradle`, then
`npm run android:release` (needs `android/app/google-services.json` and
`android/keystore.properties`, both from `~/tchova-keys`).
