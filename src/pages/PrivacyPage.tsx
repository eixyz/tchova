import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { APP_NAME } from '../lib/config';
import { tr, useLang } from '../lib/i18n';
import { PrivacyPt } from './PrivacyPt';

const CONTACT = 'info@eloviada.com';
const UPDATED = '27 December 2026';

export function PrivacyPage() {
  const lang = useLang();
  const navigate = useNavigate();
  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-zinc-200 bg-white/90 px-2 py-3 backdrop-blur md:px-6 dark:border-zinc-800 dark:bg-zinc-950/90">
        <button
          className="icon-btn"
          aria-label={tr('Back')}
          onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
        >
          <ArrowLeft className="size-5" />
        </button>
        <h1 className="text-lg font-semibold">{tr('Privacy')}</h1>
      </header>

      <article className="mx-auto max-w-2xl space-y-6 px-4 py-6 text-sm leading-relaxed text-zinc-700 md:px-6 dark:text-zinc-300">
        {lang === 'pt' ? <PrivacyPt Part={Part} Mail={Mail} /> : (<>
        <p className="text-xs text-zinc-500">Last updated {UPDATED}</p>

        <Part title="Who runs Tchova">
          <p>
            {APP_NAME} is a small chat app for friends made by Eloviada, a brand of Servimoz Daki, SU, LDA,
            a company registered in Mozambique (NUEL 105077035, registered office in Chipungumbira,
            Mossurize district, Manica). Questions about your data: <Mail />.
          </p>
        </Part>

        <Part title="What we store">
          <ul className="list-disc space-y-1 pl-5">
            <li><b>Account:</b> your email, name, @username, language, profile photo and “about you” text (if you add them) and your password, stored only as a secure hash.</li>
            <li><b>Invites and requests:</b> the invite code or link you signed up with, who invited you, and your own invite link and codes, so we know how people joined. If you sign up without a code, the Tchova admins see your name, @username and email to decide whether to approve your account; if they decline, the account is deleted.</li>
            <li><b>Chats:</b> the messages and files you send, who is in each chat, when you last read it, and your online status and “last seen” time (you can turn these two off in Settings → Privacy).</li>
            <li><b>Status:</b> the photos and texts you post as a status, who has seen them and with which emoji they reacted. They disappear after 24 hours and are then deleted.</li>
            <li><b>Games:</b> the games you play in chats (moves, results and points), so everyone in the chat can see the board and the scoreboard. Games against the computer stay on your device.</li>
            <li><b>Safety:</b> the people you block, and reports you send. A report keeps a copy of the reported message’s text so the Tchova admins can review it.</li>
            <li><b>Notifications:</b> if you turn them on, a technical address for your browser or phone that lets us send notifications to it.</li>
            <li><b>Technical logs:</b> our providers keep short-lived server logs (such as IP addresses and errors) to keep the service secure and working.</li>
          </ul>
          <p>
            In your browser we keep your login session and your settings (theme, notifications). We use no
            advertising, no analytics and no tracking cookies, and we never sell your data.
          </p>
        </Part>

        <Part title="Who can see what">
          <p>
            Messages and files can only be read by the members of that chat. Other {APP_NAME} users can find you
            by name or @username and see your name, username, photo, “about you” text and online status. Your status updates are seen by
            people you have written to and people in your groups, never by people you blocked. We do not read your
            chats, but as the operator we could technically access the database, so do not send anything you
            would not want stored on a server.
          </p>
          <p>
            If you report a message or a person, the Tchova admins see the report, your name and, for a message,
            what it said. The person you report is not told who reported them, and nobody is told when you block them.
          </p>
        </Part>

        <Part title="Services we use">
          <ul className="list-disc space-y-1 pl-5">
            <li><b>Supabase</b> stores the database and files and handles logins.</li>
            <li><b>Cloudflare</b> serves the app and sends notifications on to your devices.</li>
            <li><b>Resend</b> sends account emails (confirming your address, resetting your password).</li>
            <li>
              <b>Push services</b> of your browser or phone maker (for example Google, Apple or Mozilla) deliver
              notifications. In a browser, the contents (sender and a short preview) are encrypted for your
              device, so these services cannot read them. In the Android app they pass through Google.
            </li>
          </ul>
          <p>These providers may process data outside Mozambique, under their own security and privacy terms.</p>
        </Part>

        <Part title="How long we keep it">
          <p>
            We keep your data while you have an account. Files and photos sent in chats stay on our server
            for 30 days and are then deleted automatically; the app keeps a copy on your device (photos are
            made smaller before sending). A deleted message loses its text straight away; its file is hidden at once and deleted within
            about an hour. You can delete your account at any time in Settings → Account → Delete account: your
            profile, photo, invites, blocks, game scores, notification addresses and the files you sent are removed, and your
            messages show as “This message was deleted”.
          </p>
        </Part>

        <Part title="Your rights">
          <p>
            You can see and change your profile in Settings, and delete your account there. For a copy of
            your data, corrections or any other request, email <Mail />. We answer within 30 days.
          </p>
        </Part>

        <Part title="Age">
          <p>{APP_NAME} is for people aged 16 and over.</p>
        </Part>

        <Part title="Changes">
          <p>If we change this notice, we update the date at the top and tell users in the app when the change matters.</p>
        </Part>

        </>)}

        <p className="pt-2 text-xs text-zinc-500">
          <Link to="/" className="hover:underline">{lang === 'pt' ? 'Voltar ao' : 'Back to'} {APP_NAME}</Link>
        </p>
      </article>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">{title}</h2>
      {children}
    </section>
  );
}

function Mail() {
  return <a href={`mailto:${CONTACT}`} className="text-brand-700 hover:underline dark:text-brand-400">{CONTACT}</a>;
}
