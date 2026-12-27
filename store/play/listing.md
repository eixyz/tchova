# Tchova – Google Play listing

Everything to copy into Play Console. Images in this folder:
`icon-512.png`, `feature-graphic.png` (1024 × 500) and 8 phone screenshots in `en/`
(1080 × 2124, in display order). The screenshots use made-up people and chats from a
local test database, not real users.

App bundle: `~/Downloads/tchova-1.8-release.aab` (versionCode 9, versionName 1.8,
signed with the upload key in `~/tchova-keys`, push notifications included).
Package name: `com.eloviada.tchova`.

Safety features for Play's user-generated content policy: people can **block** anyone
(profile → Block) and **report** a message (tap it → Report), a status (flag at the
top) or a person (profile → Report). Reports land on the admin page, where admins can suspend or delete accounts.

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
`Private chat with friends. Groups, photos and games to play together.`

**Full description** (max 4000):

```
Tchova is a small, private chat app for you and your friends. Friends join with your personal invite link; anyone else waits until an admin approves them, so your chats stay among people you know.

💬 CHATS AND GROUPS
• Real-time messages with the people you invite
• Groups for your family, your team or Saturday football
• Reply, forward, edit or delete a message
• React to messages with an emoji 👍❤️😂
• Emoji panel with search
• See when friends are typing, online, or last seen
• Read ticks show when your message has been read

⭕ STATUS
• Share a photo or a few words that disappear after 24 hours
• See who has seen it, and reply to your friends' status

📷 PHOTOS AND FILES
• Send photos, documents and other files up to 10 MB
• Photos are made smaller before sending, to save your data
• Photos open full screen and stay on your phone
• Files are kept on our server for 30 days, then deleted

🎮 GAMES IN YOUR CHATS
• Billiards (8-ball), Tic-tac-toe, Four in a row, Dots and boxes and Word guess
• Every game explains how to play
• Play right inside a chat, one move at a time, even hours apart
• Play one game or a best-of-3 or best-of-5 match
• Every chat has a scoreboard and a list of past games
• Get a notification when it's your turn
• Practise against the computer on easy, medium or hard

🔔 NOTIFICATIONS
• Get notified about new messages and reactions, even when the app is closed
• Choose what you hear about, mute a chat, or hide the text on the lock screen

✉️ FRIENDS ONLY
• Share your personal invite link: friends who open it join straight away
• No link? Sign up anyway and an admin approves your account
• Turn your link off or make a new one at any time
• Group admins add and remove members

🌙 YOUR WAY
• In English and Portuguese
• Light and dark mode, and larger message text
• Profile with your name, @username, photo and a line about you
• Hide when you are online

🛡️ PRIVATE AND SAFE
• No ads, no tracking and no selling of data
• Block anyone, and report messages or people to the Tchova team
• Delete your account and your data at any time in Settings

Tchova is made by Eloviada in Mozambique. For people aged 16 and over.
```

---

## Portuguese (pt-PT) – translation

The app is in English and Portuguese, so add this translation too (Play Console → Store listing → Manage translations).

**App name** (max 30): `Tchova – Conversa com amigos`

**Short description** (max 80):
`Conversa privada com amigos. Grupos, fotos e jogos para jogar juntos.`

**Full description**:

```
O Tchova é uma pequena app de conversa privada para ti e os teus amigos. Os amigos entram com o teu link pessoal de convite; quem não tiver link espera que um administrador aprove a conta, por isso as conversas ficam entre pessoas que conheces.

💬 CONVERSAS E GRUPOS
• Mensagens em tempo real com as pessoas que convidas
• Grupos para a família, a equipa ou o futebol de sábado
• Responde a uma mensagem, edita ou apaga o que enviaste
• Reage às mensagens com um emoji 👍❤️😂
• Painel de emojis com pesquisa
• Vê quando os amigos estão a escrever, online ou a última vez que estiveram

⭕ ESTADO
• Partilha uma foto ou umas palavras que desaparecem ao fim de 24 horas
• Vê quem já viu e responde ao estado dos teus amigos

📷 FOTOS E FICHEIROS
• Envia fotos, documentos e outros ficheiros até 10 MB
• As fotos ficam mais leves antes de enviar, para poupar dados
• As fotos abrem em ecrã inteiro e ficam guardadas no telemóvel
• Os ficheiros ficam no nosso servidor 30 dias e depois são apagados

🎮 JOGOS NAS CONVERSAS
• Bilhar (bola 8), Jogo do galo, Quatro em linha, Pontos e quadrados e Adivinha a palavra
• Joga dentro da conversa, uma jogada de cada vez
• Um jogo só ou uma partida à melhor de 3 ou de 5
• Cada conversa tem uma tabela de pontos e a lista dos jogos anteriores
• Treina contra o computador

🔔 NOTIFICAÇÕES
• Recebe notificações de novas mensagens e reações, mesmo com a app fechada

✉️ SÓ AMIGOS
• Partilha o teu link pessoal: quem o abre entra logo
• Sem link? Cria a conta na mesma e um administrador aprova
• Desliga o teu link ou cria um novo quando quiseres

🛡️ PRIVADO
• Sem publicidade, sem rastreamento e sem venda de dados
• Bloqueia quem quiseres e denuncia mensagens ou pessoas
• Apaga a tua conta e os teus dados a qualquer momento nas Definições

Em português e inglês. Feito pela Eloviada em Moçambique. Para maiores de 16 anos.
```

---

## App access (App content → App access)

Tchova needs an account, and new accounts need an invite or an admin's approval, so reviewers need a ready account:

- Choose **"All or some functionality is restricted"**.
- In Tchova open Settings → Invite friends, copy your personal link, open it in a
  private browser window and sign up with a second email address you control, then
  confirm the email. (The link lets it in straight away, no approval needed.)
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
| Photos and videos → Photos (profile photo, photos sent in chats or as a status; chat files are deleted from the server after 30 days, status photos after a day) | Yes | Yes | App functionality |
| Files and docs (files sent in chats) | Yes | Yes | App functionality |
| Messages → Other in-app messages | Yes | No | App functionality |
| App activity → Other actions (online status, last seen, read receipts, reactions, game moves and scores) | Yes | No | App functionality |
| App activity → Other user-generated content (status texts, the “about you” line, reports you send, people you block) | Yes | Yes | App functionality (safety) |
| Device or other IDs (push token) | Yes | Yes | App functionality (notifications) |

Not collected: location, contacts, financial info, health, audio, browsing history.
No analytics, no ads SDK.

## Content rating (IARC questionnaire)

- Category: **Social / communication** (the games are simple board games, no gambling).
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
- User-generated content: chats are private between invited members. Users can block
  people and report messages or people in the app; admins review reports on the admin
  page and can suspend or delete accounts.

## Before each update

Bump `versionCode` (and `versionName`) in `android/app/build.gradle`, then
`npm run android:release` (needs `android/app/google-services.json` and
`android/keystore.properties`, both from `~/tchova-keys`).
