// A small emoji panel for the message box. No library: a curated list with
// search words (English + a few Portuguese), grouped, plus recently used.
import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { tr } from '../lib/i18n';

// "emoji words words, emoji words, ..." per group.
const RAW: [string, string][] = [
  ['Smileys', `😀 smile happy grin sorriso, 😃 smile happy, 😄 smile laugh, 😁 grin, 😆 laugh, 😅 sweat relief, 🤣 rofl laugh rir, 😂 joy laugh tears rir, 🙂 smile, 🙃 upside, 😉 wink, 😊 blush smile, 😇 angel innocent, 🥰 love hearts amor, 😍 love heart eyes amor, 🤩 star struck, 😘 kiss beijo, 😗 kiss, 😚 kiss, 😋 yum tasty, 😛 tongue, 😜 wink tongue crazy, 🤪 crazy zany, 😝 tongue, 🤑 money dinheiro, 🤗 hug abraço, 🤭 oops giggle, 🤫 shush quiet, 🤔 think pensar, 🤐 zip quiet, 🤨 raised eyebrow, 😐 neutral, 😑 expressionless, 😶 silent, 😏 smirk, 😒 unamused, 🙄 eye roll, 😬 grimace, 😮‍💨 exhale relief, 🤥 lie, 😌 relieved, 😔 pensive sad, 😪 sleepy, 🤤 drool, 😴 sleep dormir, 😷 mask sick, 🤒 sick doente, 🤕 hurt, 🤢 nausea, 🤮 vomit, 🥵 hot calor, 🥶 cold frio, 🥴 woozy, 😵 dizzy, 🤯 mind blown, 🤠 cowboy, 🥳 party festa, 😎 cool sunglasses, 🤓 nerd, 🧐 monocle, 😕 confused, 😟 worried, 🙁 frown, 😮 wow surprised, 😯 hushed, 😲 astonished, 😳 flushed, 🥺 pleading please, 🥹 holding tears, 😦 frown, 😧 anguish, 😨 fear medo, 😰 anxious, 😥 sad relieved, 😢 cry sad chorar triste, 😭 sob cry chorar, 😱 scream, 😖 confounded, 😣 persevere, 😞 disappointed, 😓 sweat, 😩 weary, 😫 tired cansado, 🥱 yawn, 😤 triumph huff, 😡 angry raiva, 😠 angry, 🤬 swear, 😈 devil, 💀 skull dead, 💩 poop, 🤡 clown, 👻 ghost, 👽 alien, 🤖 robot, 😺 cat smile, 😹 cat joy, 😻 cat love, 🙈 see no evil monkey, 🙉 hear no evil, 🙊 speak no evil`],
  ['Gestures', `👍 thumbs up like yes ok sim, 👎 thumbs down no não, 👌 ok, 🤌 pinched, ✌️ peace victory, 🤞 fingers crossed luck sorte, 🤟 love you, 🤘 rock, 🤙 call me, 👈 left, 👉 right, 👆 up, 👇 down, ☝️ one, ✋ hand stop, 🤚 hand, 🖐️ hand, 🖖 vulcan, 👋 wave hello bye olá tchau, 👏 clap parabéns, 🙌 raise hands celebrate, 👐 open hands, 🤲 palms, 🤝 handshake deal, 🙏 pray thanks please obrigado, 💪 strong muscle força, 🫶 heart hands, ✍️ write, 💅 nails, 🤳 selfie, 👀 eyes look, 👁️ eye, 🧠 brain, 👶 baby bebé, 🧒 child, 👦 boy, 👧 girl, 🧑 person, 👨 man homem, 👩 woman mulher, 🧓 older, 👴 old man, 👵 old woman avó, 🙋 raise hand, 🙅 no, 🙆 ok, 🤷 shrug, 🤦 facepalm, 💁 info, 🙇 bow, 👮 police, 👷 worker, 🧑‍🍳 cook, 🧑‍🎓 student, 🧑‍🏫 teacher, 🧑‍⚕️ doctor, 💃 dance dançar, 🕺 dance, 🏃 run correr, 🚶 walk, 👫 couple, 👪 family família`],
  ['Hearts', `❤️ heart love red amor coração, 🧡 orange heart, 💛 yellow heart, 💚 green heart, 💙 blue heart, 💜 purple heart, 🖤 black heart, 🤍 white heart, 🤎 brown heart, 💔 broken heart, ❣️ heart, 💕 hearts, 💞 hearts, 💓 heartbeat, 💗 growing heart, 💖 sparkle heart, 💘 cupid, 💝 gift heart, 💋 kiss, 💯 hundred perfect, 💢 anger, 💥 boom, 💫 dizzy, 💦 sweat, 💨 dash, 🔥 fire hot fogo, ✨ sparkles, ⭐ star estrela, 🌟 star glow, ⚡ zap, 🎉 party tada celebrate festa, 🎊 confetti, 🎈 balloon, 🎁 gift present presente, 🎂 birthday cake aniversário, 🏆 trophy win, 🥇 gold first, 🥈 silver, 🥉 bronze, 🏅 medal, ✅ check yes done, ❌ cross no, ❓ question, ❗ exclamation, ⚠️ warning, 💤 sleep zzz, 🆗 ok, 🆒 cool, 🆕 new, 🔝 top`],
  ['Animals & nature', `🐶 dog cão, 🐱 cat gato, 🐭 mouse, 🐰 rabbit, 🦊 fox, 🐻 bear, 🐼 panda, 🐨 koala, 🐯 tiger, 🦁 lion leão, 🐮 cow, 🐷 pig, 🐸 frog, 🐵 monkey macaco, 🐔 chicken galinha, 🐧 penguin, 🐦 bird, 🦅 eagle, 🦉 owl, 🦇 bat, 🐺 wolf, 🐴 horse, 🦄 unicorn, 🐝 bee, 🦋 butterfly, 🐌 snail, 🐞 ladybug, 🐜 ant, 🦟 mosquito, 🕷️ spider, 🐢 turtle, 🐍 snake, 🦎 lizard, 🐊 crocodile, 🦒 giraffe, 🐘 elephant, 🦏 rhino, 🦛 hippo, 🦓 zebra, 🐆 leopard, 🐃 buffalo, 🐐 goat cabrito, 🐙 octopus polvo, 🦑 squid lula, 🦐 shrimp camarão, 🦀 crab caranguejo, 🐠 fish peixe, 🐬 dolphin, 🐳 whale, 🦈 shark, 🌸 blossom flower flor, 🌹 rose, 🌻 sunflower, 🌺 hibiscus, 🌷 tulip, 🌱 seedling, 🌴 palm tree coqueiro, 🌳 tree árvore, 🍀 clover luck, 🍁 leaf, 🌵 cactus, ☀️ sun sol, 🌤️ sun cloud, ⛅ cloudy, 🌧️ rain chuva, ⛈️ storm, 🌈 rainbow, ❄️ snow, 🌊 wave sea mar, 🌙 moon lua, 🌍 earth world`],
  ['Food', `🍏 apple, 🍎 apple maçã, 🍐 pear, 🍊 orange laranja, 🍋 lemon, 🍌 banana, 🍉 watermelon melancia, 🍇 grapes, 🍓 strawberry, 🫐 blueberry, 🍒 cherry, 🍑 peach, 🥭 mango manga, 🍍 pineapple ananás, 🥥 coconut coco, 🥝 kiwi, 🍅 tomato, 🥑 avocado abacate, 🌶️ pepper piri piri, 🌽 corn milho, 🥕 carrot, 🥔 potato batata, 🍠 sweet potato, 🥜 peanut amendoim, 🍞 bread pão, 🥖 baguette, 🧀 cheese, 🥚 egg ovo, 🍳 cooking, 🥓 bacon, 🍗 chicken leg frango, 🍖 meat carne, 🌭 hotdog, 🍔 burger, 🍟 fries, 🍕 pizza, 🥪 sandwich, 🌮 taco, 🍝 pasta, 🍜 noodles, 🍲 stew, 🍛 curry caril, 🍣 sushi, 🍤 shrimp prawn, 🍚 rice arroz, 🍦 ice cream gelado, 🍩 donut, 🍪 cookie, 🎂 cake bolo, 🍰 cake, 🧁 cupcake, 🍫 chocolate, 🍬 candy, 🍭 lollipop, 🍯 honey, ☕ coffee café, 🍵 tea chá, 🧃 juice sumo, 🥤 soda, 🍺 beer cerveja, 🍻 cheers beers, 🥂 cheers champagne, 🍷 wine vinho, 🥃 whisky, 🍹 cocktail, 🧊 ice, 🍽️ dinner jantar`],
  ['Activities & travel', `⚽ football soccer futebol bola, 🏀 basketball, 🏈 football, ⚾ baseball, 🎾 tennis, 🏐 volleyball, 🏉 rugby, 🎱 pool, 🏓 ping pong, 🏸 badminton, 🥊 boxing, 🥅 goal golo, ⛳ golf, 🏊 swim nadar, 🚴 bike, 🏋️ gym, 🧘 yoga, 🎮 game play jogo, 🎲 dice, ♟️ chess, 🧩 puzzle, 🎯 target, 🎳 bowling, 🎨 art, 🎬 movie film, 🎤 sing microphone, 🎧 music headphones, 🎵 music música, 🎶 music notes, 🎸 guitar, 🥁 drum, 🎹 piano, 📚 books study estudar, 📖 book, ✏️ pencil, 📝 note memo, 💼 work trabalho, 💻 laptop computer, 📱 phone telefone, 📷 camera foto, 📺 tv, ⏰ alarm clock, ⌛ time, 💡 idea ideia, 💰 money, 💵 dollar, 💳 card, 🔑 key chave, 🏠 house home casa, 🏫 school escola, 🏥 hospital, ⛪ church igreja, 🕌 mosque, 🏖️ beach praia, 🏝️ island ilha, ⛰️ mountain, 🚗 car carro, 🚕 taxi, 🚌 bus machimbombo chapa, 🚚 truck, 🏍️ motorbike, 🚲 bicycle, 🛵 scooter, 🚂 train comboio, ✈️ plane avião, 🚀 rocket, ⛵ boat, 🚢 ship barco, ⛽ fuel, 🗺️ map, 📍 pin location, 🇲🇿 mozambique moçambique flag bandeira, 🇵🇹 portugal flag, 🇧🇷 brazil flag, 🇿🇦 south africa flag, 🇩🇪 germany flag, 🇬🇧 uk flag`],
];

type Item = { e: string; words: string };
const GROUPS: { name: string; items: Item[] }[] = RAW.map(([name, s]) => ({
  name,
  items: s.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    const i = x.indexOf(' ');
    return i < 0 ? { e: x, words: '' } : { e: x.slice(0, i), words: x.slice(i + 1).toLowerCase() };
  }),
}));
const ALL = [...new Map(GROUPS.flatMap((g) => g.items).map((x) => [x.e, x])).values()];

const RECENT_KEY = 'emoji-recent';
function readRecent(): string[] {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]; } catch { return []; }
}
function remember(e: string) {
  const list = [e, ...readRecent().filter((x) => x !== e)].slice(0, 24);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}

const strip = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function EmojiPicker({ onPick, onClose }: { onPick: (emoji: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [recent] = useState(readRecent);
  const found = useMemo(() => {
    const t = strip(q.trim());
    if (!t) return null;
    return ALL.filter((x) => strip(x.words).split(' ').some((w) => w.startsWith(t)) || strip(x.words).includes(t));
  }, [q]);

  const pick = (e: string) => { remember(e); onPick(e); };
  const grid = (items: string[]) => (
    <div className="grid grid-cols-8 gap-0.5 sm:grid-cols-10">
      {items.map((e) => (
        <button key={e} type="button" onClick={() => pick(e)} aria-label={e}
          className="flex aspect-square items-center justify-center rounded-lg text-2xl hover:bg-zinc-100 active:scale-90 dark:hover:bg-zinc-800">
          {e}
        </button>
      ))}
    </div>
  );

  return (
    <div className="mb-2 rounded-2xl border border-zinc-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-950" role="dialog" aria-label={tr('Emoji')}>
      <div className="flex items-center gap-2 border-b border-zinc-100 p-2 dark:border-zinc-800">
        <Search className="ml-1 size-4 shrink-0 text-zinc-400" />
        <input
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-500"
          placeholder={tr('Search emoji (e.g. love, rir, festa)')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') onClose(); if (e.key === 'Enter' && found?.[0]) { e.preventDefault(); pick(found[0].e); } }}
          aria-label={tr('Search emoji')}
        />
        <button type="button" className="icon-btn size-7" onClick={onClose} aria-label={tr('Close emoji')}>
          <X className="size-4" />
        </button>
      </div>
      <div className="scroll-thin max-h-60 overflow-y-auto p-2">
        {found ? (
          found.length ? grid(found.map((x) => x.e)) : <p className="py-6 text-center text-sm text-zinc-500">{tr('No emoji found.')}</p>
        ) : (
          <>
            {recent.length > 0 && (
              <section className="mb-2">
                <h3 className="mb-1 px-1 text-xs font-semibold text-zinc-500">{tr('Recent')}</h3>
                {grid(recent)}
              </section>
            )}
            {GROUPS.map((g) => (
              <section key={tr(g.name)} className="mb-2">
                <h3 className="mb-1 px-1 text-xs font-semibold text-zinc-500">{tr(g.name)}</h3>
                {grid(g.items.map((x) => x.e))}
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
