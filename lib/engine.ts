import type {
  Analysis,
  BriefField,
  Category,
  ClientQuestion,
  BriefVersion,
  CategoryDiff,
  ClientReply,
  Deliverable,
  Label,
  ReplyChange,
  ReviewItem,
  Span,
  VagueFlag,
  VersionDiff,
} from "./types";
import { CATEGORY_LABEL, MISSING_QUESTION, PRIORITY_BY_CATEGORY, VAGUE_TERMS } from "./lexicon";
import { cap, clauses, quoteFor, uid, type Clause } from "./text";

/** Every brief needs these. Anything not found in the request becomes Missing. */
export const CHECKLIST: Category[] = [
  "type",
  "goal",
  "audience",
  "scope",
  "features",
  "content",
  "design",
  "platforms",
  "deadline",
  "budget",
  "tech",
  "acceptance",
  "maintenance",
];

interface Hit {
  category: Category;
  label: "confirmed" | "unclear";
  value: string;
  span: Span;
  note?: string;
  question?: string;
  key?: string; // dedupe key
}

function each(rx: RegExp, text: string, fn: (m: RegExpExecArray) => void) {
  const r = new RegExp(rx.source, rx.flags.includes("g") ? rx.flags : rx.flags + "g");
  let m: RegExpExecArray | null;
  while ((m = r.exec(text))) {
    fn(m);
    if (m[0].length === 0) r.lastIndex++;
  }
}

const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

// ------------------------------------------------------------------ detectors

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const NUMWORD = "(?:\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|a|an|a couple of|a few)";
const DAY = "(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)";

function detectType(t: string, hits: Hit[]) {
  const rules: [RegExp, (m: RegExpExecArray) => string, "confirmed" | "unclear", string?][] = [
    [/\b(e-?commerce|online (?:store|shop)|web ?shop)(?: (?:website|site|app|platform))?\b/gi, () => "E-commerce store", "confirmed"],
    [/\blanding page\b/gi, () => "Landing page", "confirmed"],
    [/\b(android|ios|iphone|mobile|flutter|react native) (?:app|application)s?\b/gi, (m) => (/mobile/i.test(m[1]) ? "Mobile app" : `Mobile app (${m[1]})`), "confirmed"],
    [/\bweb[- ]?(?:app|application)s?\b/gi, () => "Web application", "confirmed"],
    [/\bportfolio (?:website|site)\b/gi, () => "Portfolio website", "confirmed"],
    [/\b(?:website|web ?site|webpage|web page|site)s?\b/gi, () => "Website", "confirmed"],
    [/\b(?:chat ?bot|whatsapp bot|telegram bot|discord bot)\b/gi, () => "Chatbot", "confirmed"],
    [/\b(?:app|application)s?\b/gi, () => "App", "unclear", "It says \"app\" but not whether that means a website, a web app, or an Android/iOS app."],
    [/\b(?:platform|portal|system|software|tool|solution)\b/gi, (m) => cap(m[0].toLowerCase()), "unclear", "It's called a platform/system, but the actual product form (website, web app, mobile app) isn't stated."],
  ];
  for (const [rx, val, label, note] of rules) {
    let found: Hit | null = null;
    each(rx, t, (m) => {
      if (found) return;
      found = { category: "type", label, value: val(m), span: { start: m.index, end: m.index + m[0].length }, note, key: "type" };
    });
    if (found) {
      const f = found as Hit;
      if (label === "unclear") f.question = MISSING_QUESTION.type.question;
      hits.push(f);
      return;
    }
  }
}

const BUSINESS =
  "(bakery|restaurant|caf[eé]|coffee shop|shop|store|boutique|clinic|hospital|salon|spa|gym|school|college|coaching(?: centre| center| institute)?|tuition(?: centre| center| classes)?|startup|company|business|agency|hotel|homestay|ngo|club|fest|event|brand|studio|firm|practice|pharmacy|kirana(?: store)?|supermarket|cloud kitchen|bike rental|car rental|rental business|real estate(?: business| firm)?|travel agency|photography(?: business| studio)?|fitness studio|dental clinic|bookstore|book store|jewell?ery(?: shop| store)?|clothing(?: brand| store| shop)?|catering(?: business| service)?|tiffin service|food truck|bakery business|interior design(?: firm| business)?|law firm|ca firm|consultancy|hostel|pg|tea stall|sweet shop|florist|pet shop|pet store|ice cream (?:shop|parlou?r)|wedding planning(?: business)?|event management(?: company)?|dance (?:school|academy|studio)|music (?:school|academy|class(?:es)?)|academy|institute|temple|church|society|apartment association|department|team|community)";

function detectGoal(t: string, cls: Clause[], hits: Hit[]) {
  each(new RegExp(`\\b(?:for|of|about)\\s+(?:my|our|a|an|the|his|her|their)\\s+(?:own\\s+|small\\s+|new\\s+|local\\s+|family\\s+|home[- ]?based\\s+|upcoming\\s+|college\\s+|online\\s+)*${BUSINESS}\\b`, "gi"), t, (m) => {
    hits.push({ category: "goal", label: "confirmed", value: `Built for the client's ${m[1].toLowerCase()}`, span: { start: m.index, end: m.index + m[0].length }, key: "goal-biz" });
  });
  each(new RegExp(`\\b(?:we are|we're|i am|i'm|i run|we run|i own|we own|i have|we have|this is)\\s+(?:a|an)\\s+(?:small\\s+|new\\s+|local\\s+|family\\s+|home[- ]?based\\s+)*${BUSINESS}\\b`, "gi"), t, (m) => {
    hits.push({ category: "goal", label: "confirmed", value: `Built for the client's ${m[1].toLowerCase()}`, span: { start: m.index, end: m.index + m[0].length }, key: "goal-biz" });
  });
  each(
    /\b(so that|in order to|to help|to sell|to showcase|to show ?case|to display|to show|to get (?:more )?(?:customers|orders|leads|bookings|clients|students|sales|enquiries|inquiries)|to attract|to promote|to manage|to track|to let|to allow|to take (?:orders|bookings)|to accept|to collect|to increase|to grow|to reach|to list|to share|where (?:customers|users|people|students|clients|visitors|members) can|which (?:lets|allows)|that (?:lets|allows))\b/gi,
    t,
    (m) => {
      const cl = cls.find((c) => m.index >= c.start && m.index < c.end);
      const end = cl ? cl.end : m.index + m[0].length;
      let value = t.slice(m.index, Math.min(end, m.index + 90)).replace(/[.,;\s]+$/, "");
      if (end > m.index + 90) value = value.replace(/\s+\S*$/, "") + "…";
      hits.push({ category: "goal", label: "confirmed", value: cap(value), span: { start: m.index, end: m.index + m[0].length }, key: "goal-" + value.toLowerCase().slice(0, 30) });
    }
  );
}

function detectAudience(t: string, hits: Hit[]) {
  const seen = new Set<string>();
  each(
    /\b(customers?|clients?|students?|users?|parents|patients|kids|children|teachers|employees|staff|tourists|travell?ers|members|buyers|sellers|vendors|visitors|guests|subscribers|readers|businesses|farmers|doctors|recruiters|alumni|volunteers|donors|attendees|participants|investors|shoppers|followers|faculty|freelancers|homeowners|tenants|landlords)\b(?![- ]friendly)/gi,
    t,
    (m) => {
      let w = m[1].toLowerCase();
      if (w.endsWith("s") && !["businesses", "parents", "patients"].includes(w)) w = w;
      const k = w.replace(/s$/, "").replace(/ie$/, "y");
      if (seen.has(k)) return;
      seen.add(k);
      hits.push({ category: "audience", label: "confirmed", value: cap(w), span: { start: m.index, end: m.index + m[0].length }, key: "aud-" + k });
    }
  );
}

const PAGE_WORDS =
  "home(?:page)?|landing|about(?: us| me)?|contact(?: us)?|services?|menu|gallery|blog|pricing|faq|testimonials?|portfolio|team|our team|careers|events?|shop|products?|product listing|product details?|cart|checkout|login|sign ?up|registration|profile|dashboard|admin|booking|orders?|privacy policy|terms(?: and conditions)?|courses?|projects?|work|news|reviews|achievements|results|admissions|faculty|facilities|rooms|offers|locations?|branches|donate|donation|sponsors|schedule|timetable|speakers|resources|downloads";

function normPage(p: string): string {
  let s = p.toLowerCase().trim().replace(/\s+/g, " ");
  s = s.replace(/^(a|an|the|our|my)\s+/, "");
  s = s.replace(/\s+(page|section|screen|tab)s?$/, "");
  if (s === "homepage" || s === "landing") s = "home";
  s = s.replace(/^(about|contact) (us|me)$/, "$1");
  return s;
}

/** "around", "about", "approx", "like", "roughly", "maybe", "~" right before a number. */
const HEDGE_BEFORE = /\b(around|about|approx(?:imately|\.)?|roughly|maybe|like|somewhere around|nearly)\s*$|~\s*$/i;

function detectScope(t: string, hits: Hit[]) {
  each(new RegExp(`\\b(${NUMWORD}|single|1-|one-)[- ]?(page|screen|section|pager)s?\\b`, "gi"), t, (m) => {
    const n = m[1].toLowerCase();
    if (/^(a|an|a few|a couple of)$/.test(n)) return; // handled as vague / ignored
    const count = n === "single" || n === "1-" || n === "one-" ? "1" : n;
    const unit = m[2].toLowerCase() === "pager" ? "page" : m[2].toLowerCase();
    const value = `${count} ${unit}${count === "1" || count === "one" ? "" : "s"}`;
    const hedge = t.slice(Math.max(0, m.index - 16), m.index).match(HEDGE_BEFORE);
    if (hedge) {
      const start = m.index - hedge[0].length;
      hits.push({ category: "scope", label: "unclear", value: `Page count is approximate ("${hedge[0].trim()} ${value}")`, span: { start, end: m.index + m[0].length }, note: "An approximate page count can grow after you quote.", question: `You said ${hedge[0].trim().toLowerCase()} ${value}. What is the exact number of ${unit}s, and is the list final?`, key: "scope-count" });
      return;
    }
    hits.push({ category: "scope", label: "confirmed", value, span: { start: m.index, end: m.index + m[0].length }, key: "scope-count" });
  });
  const pages = new Map<string, Span>();
  each(new RegExp(`\\b(${PAGE_WORDS})\\s+(?:page|section|screen|tab)s?\\b`, "gi"), t, (m) => {
    const k = normPage(m[1]);
    if (!pages.has(k)) pages.set(k, { start: m.index, end: m.index + m[0].length });
  });
  // lists: "pages: home, about and contact" / "sections like gallery, menu"
  each(/\b(?:pages?|sections?|screens?|tabs?)\s*(?::|-|–|like|such as|including|for|namely|with|are)\s*([^.\n;!?]{3,200})/gi, t, (m) => {
    const listStart = m.index + m[0].length - m[1].length;
    const pageRx = new RegExp(`\\b(${PAGE_WORDS})\\b`, "gi");
    each(pageRx, m[1], (p) => {
      const k = normPage(p[1]);
      if (!pages.has(k)) pages.set(k, { start: listStart + p.index, end: listStart + p.index + p[0].length });
    });
  });
  for (const [k, span] of pages) {
    hits.push({ category: "scope", label: "confirmed", value: `${cap(k)} page`, span, key: "page-" + k });
  }
}

interface FeatureRule {
  rx: RegExp;
  name: string | ((m: RegExpExecArray) => string);
  followUp?: string;
  skipIf?: RegExp; // if the whole request matches this, no follow-up needed
  altIf?: { rx: RegExp; q: string }; // a narrower follow-up when the request already answers part of it
}

const FEATURES: FeatureRule[] = [
  { rx: /\b(?:admin(?: panel| dashboard| side| area| page| login|istrator panel)|cms|content management(?: system)?|back[- ]?end panel|(?:to |can |should |must )?(?:manage|update|edit|add) (?:the |my |our )?(?:products|orders|content|menu|posts|listings|inventory|bookings|prices|items|courses|events|timings|hours|schedule|offers|photos|gallery|blog|news|results|notices)(?: (?:myself|ourselves|by myself))?)\b/gi, name: "Admin panel to manage content", followUp: "What exactly should the admin be able to add or change (products, prices, orders, content, users)?" },
  { rx: /\b(?:contact|enquiry|inquiry|feedback|query|quote request|lead) forms?\b/gi, name: "Contact / enquiry form", followUp: "Where should form submissions go: your email, WhatsApp, or a dashboard?" },
  { rx: /\b(?:registration|application|sign[- ]?up|order|booking|admission) forms?\b/gi, name: (m) => cap(m[0].toLowerCase()) },
  { rx: /\b(?:online )?(?:booking|bookings|appointments?|reservations?|book (?:a |an )?(?:table|slot|appointment|session|room|ride|class|ticket|demo|consultation)s?|schedul(?:e|ing) (?:appointments?|sessions?|calls?|demos?)|slot booking)\b/gi, name: "Online booking / appointments", followUp: "How should bookings work: fixed time slots, do you confirm each one, and are there cancellation rules?" },
  { rx: /\b(?:online payments?|payment gateway|payments?|pay online|razorpay|stripe|paypal|upi|paytm|phonepe|gpay|google pay|cash on delivery|cod|card payments?)\b/gi, name: "Online payments", followUp: "Which payment methods do you need (UPI, cards, cash on delivery), and do you already have a Razorpay/Stripe account?", skipIf: /\b(razorpay|stripe|paypal|cashfree|instamojo)\b/i, altIf: { rx: /\b(upi|cards?|cash on delivery|cod|gpay|google pay|phonepe|paytm)\b/i, q: "Do you already have a payment gateway account (Razorpay, Cashfree, Stripe), or should I set one up for you?" } },
  { rx: /\bregister(?:ing)? for (?:the )?(?:events?|workshops?|courses?|classes|competitions?|sessions?|hackathons?|matches|tournaments?|trips?)\b|\bevent registrations?\b|\bonline registrations?\b/gi, name: "Online registration", followUp: "What details should people fill in when registering, and is there a registration fee?" },
  { rx: /\b(?:log ?in|sign ?in|sign ?up|user accounts?|accounts? for (?:users|customers|students|members)|authentication|otp (?:login|verification)|user registration|register)\b/gi, name: "User login / accounts", followUp: "Who needs to log in (customers, admins, both), and how: email and password, OTP, or Google?" },
  { rx: /\b(?:add to )?cart\b|\bcheck ?out\b/gi, name: "Shopping cart & checkout" },
  { rx: /\b(?:take|accept|place|receive|get|manage) (?:online )?orders?\b|\border(?:ing)? (?:online|system|tracking|management)\b|\border (?:\w+ ){1,2}online\b|\bonline order(?:s|ing)?\b|\bfood ordering\b/gi, name: "Online ordering", followUp: "How should orders reach you, and do you deliver, offer pickup, or both?" },
  { rx: /\b(?:delivery|order|shipment|package) tracking\b|\btrack (?:orders?|deliveries|delivery|shipments?)\b/gi, name: "Order / delivery tracking" },
  { rx: /\bsearch(?: bar| feature| option| function(?:ality)?)?\b/gi, name: "Search" },
  { rx: /\b(?:filters?|filtering|sort(?:ing)? options?)\b/gi, name: "Filters / sorting" },
  { rx: /\b(?:blogs?|articles|news section|news updates)\b/gi, name: "Blog / articles", followUp: "Who will write the blog posts, and how often will new ones be added?" },
  { rx: /\b(?:photo gallery|image gallery|gallery|image slider|slider|carousel|lookbook)\b/gi, name: "Photo gallery" },
  { rx: /\b(?:newsletter|email (?:sign ?up|subscription|list)|subscribe button|mailing list)\b/gi, name: "Newsletter sign-up" },
  { rx: /\b(?:customer reviews?|reviews?|ratings?|testimonials?|star ratings?)\b/gi, name: "Reviews / testimonials" },
  { rx: /\b(?:google maps?|location map|maps?)\b/gi, name: "Map / location" },
  { rx: /\bwhats ?app(?: button| chat| integration| link| support| ordering| orders?| contact| icon)?\b/gi, name: "WhatsApp contact button" },
  { rx: /\b(?:live chat|chat ?bot|ai chat(?:bot)?|chat support|chat feature|in[- ]app chat|messaging)\b/gi, name: "Chat / chatbot", followUp: "Should the chat be answered by a person live, or by an automated bot with set answers?" },
  { rx: /\b(?:push notifications?|notifications?|email alerts?|sms alerts?|reminders?|email confirmations?|sms)\b/gi, name: "Notifications / reminders", followUp: "Which notifications are needed, and through which channel (email, SMS, WhatsApp, push)?" },
  { rx: /\b(?:file uploads?|upload(?:s|ing)?|attachments?|document uploads?)\b/gi, name: "File uploads" },
  { rx: /\b(?:analytics|reports?|insights|statistics|sales report)\b/gi, name: "Reports / analytics" },
  { rx: /\b(?:multi[- ]?lingual|multi[- ]?language|multiple languages|(?:telugu|hindi|tamil|kannada|malayalam|marathi|bengali|gujarati|urdu|english) (?:and|&) (?:telugu|hindi|tamil|kannada|malayalam|marathi|bengali|gujarati|urdu|english)|language (?:switch|toggle|option|selector))\b/gi, name: "Multiple languages" },
  { rx: /\bdark mode\b/gi, name: "Dark mode" },
  { rx: /\b(?:social media|instagram|facebook|youtube|linkedin|twitter)(?: (?:links?|feed|integration|icons?|handles?|buttons?))\b|\bsocial (?:links|icons|sharing|media links)\b/gi, name: "Social media links" },
  { rx: /\b(?:inventory|stock (?:management|tracking|levels))\b/gi, name: "Inventory / stock management" },
  { rx: /\b(?:invoices?|invoicing|billing system|bills?|receipts?)\b/gi, name: "Invoices / billing" },
  { rx: /\b(?:events? calendar|calendar)\b/gi, name: "Calendar" },
  { rx: /\bcertificates?\b/gi, name: "Certificates" },
  { rx: /\b(?:quiz(?:zes)?|mock tests?|online tests?|online exams?)\b/gi, name: "Quizzes / tests" },
  { rx: /\b(?:online courses?|video lessons?|video classes|course videos|lms|learning management)\b/gi, name: "Courses / lessons" },
  { rx: /\b(?:video calls?|video streaming|live streaming|live classes)\b/gi, name: "Live video" },
  { rx: /\b(?:pdf brochure|brochure download|downloadable (?:pdf|brochure|menu)|downloads? section)\b/gi, name: "Downloads" },
  { rx: /\b(?:coupons?|discount codes?|promo codes?|offer codes?)\b/gi, name: "Coupons / discounts" },
  { rx: /\bwish ?lists?\b/gi, name: "Wishlist" },
  { rx: /\b(?:doctor|team|staff|trainer|teacher|faculty|speaker|agent|member) (?:profiles?|bios?|details)\b/gi, name: "Team / staff profiles" },
  { rx: /\bbrowse (?:the |our |all )?(?:products|items|collections?|catalog(?:ue)?|menu|listings|properties|courses)\b/gi, name: "Product catalogue / listings", followUp: "Roughly how many products or listings will there be at launch, and who adds them?" },
  { rx: /\b(?:product listings?|product catalog(?:ue)?|catalog(?:ue)?|product pages?|listings?)\b/gi, name: "Product catalogue / listings", followUp: "Roughly how many products or listings will there be at launch, and who adds them?" },
  { rx: /\b(?:user dashboard|student dashboard|customer dashboard|my account|dashboard)\b/gi, name: "User dashboard" },
  { rx: /\b(?:leaderboard|points system|rewards?|loyalty (?:points|program))\b/gi, name: "Rewards / points" },
];

function detectFeatures(t: string, hits: Hit[]) {
  const taken: Span[] = [];
  const byName = new Map<string, Hit>();
  for (const f of FEATURES) {
    each(f.rx, t, (m) => {
      const span = { start: m.index, end: m.index + m[0].length };
      if (taken.some((s) => overlaps(s, span))) return;
      const name = typeof f.name === "string" ? f.name : f.name(m);
      taken.push(span);
      if (byName.has(name)) return;
      const h: Hit = { category: "features", label: "confirmed", value: name, span, key: "feat-" + name.toLowerCase() };
      if (f.followUp && !(f.skipIf && f.skipIf.test(t))) h.question = f.altIf && f.altIf.rx.test(t) ? f.altIf.q : f.followUp;
      byName.set(name, h);
      hits.push(h);
    });
  }
}

function detectContent(t: string, hits: Hit[]) {
  const ASSET = "(?:content|text|texts|copy|photos?|pictures|pics|images|logo|videos?|menu|details|information|info|prices|price list|product (?:list|details|photos|images)|descriptions?)";
  let owner = false;
  each(new RegExp(`\\b(?:i|we)(?:'ll|'d| will| can| would| shall| have| already have| am going to| are going to| will be)?\\s+(?:also\\s+)?(?:provide|send|share|give|write|supply|handle|prepare|upload|have|add|email)\\b[^.\\n;!?]{0,60}?\\b${ASSET}\\b`, "gi"), t, (m) => {
    owner = true;
    hits.push({ category: "content", label: "confirmed", value: "Client provides content / assets", span: { start: m.index, end: m.index + m[0].length }, key: "content-client" });
  });
  each(new RegExp(`\\b${ASSET}\\s+(?:will be|is|are|can be)\\s+(?:provided|shared|sent|given|ready)(?:\\s+by\\s+(?:me|us))?\\b`, "gi"), t, (m) => {
    owner = true;
    hits.push({ category: "content", label: "confirmed", value: "Client provides content / assets", span: { start: m.index, end: m.index + m[0].length }, key: "content-client" });
  });
  each(new RegExp(`\\b(?:you|u)\\s+(?:can |should |will |need to |have to |must |also )*(?:write|create|design|make|prepare|take|source|arrange|handle)\\b[^.\\n;!?]{0,40}?\\b${ASSET}\\b`, "gi"), t, (m) => {
    owner = true;
    hits.push({ category: "content", label: "confirmed", value: "Developer creates content / assets", span: { start: m.index, end: m.index + m[0].length }, key: "content-dev" });
  });
  if (!owner) {
    each(/\b(content|photos|pictures|images|logo|copywriting|product photos|text content)\b/gi, t, (m) => {
      hits.push({
        category: "content",
        label: "unclear",
        value: `"${m[0]}" is mentioned, but not who provides it`,
        span: { start: m.index, end: m.index + m[0].length },
        note: "Content is referred to, but the request doesn't say who supplies it or when.",
        question: `You mentioned "${m[0]}". Will you provide it, or should it be created? When will it be ready?`,
        key: "content-mention",
      });
    });
  }
}

const COLOURS = "(?:red|blue|green|black|white|yellow|orange|purple|violet|pink|gold(?:en)?|silver|maroon|navy|teal|grey|gray|brown|beige|cream|pastel|neon|dark|light|sky blue|royal blue|olive|mint|peach|lavender|turquoise)";

function detectDesign(t: string, hits: Hit[]) {
  each(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi, t, (m) => {
    hits.push({ category: "design", label: "confirmed", value: `Colour ${m[0]}`, span: { start: m.index, end: m.index + m[0].length }, key: "col-" + m[0].toLowerCase() });
  });
  each(new RegExp(`\\b(${COLOURS}(?:(?:\\s*,\\s*|\\s+(?:and|&|with|or)\\s+)${COLOURS})*)\\s+(colou?rs?|colou?r scheme|theme|palette|tones?|background|look)\\b`, "gi"), t, (m) => {
    hits.push({ category: "design", label: "confirmed", value: `Colours: ${m[1].toLowerCase()}`, span: { start: m.index, end: m.index + m[0].length }, key: "colours" });
  });
  each(/\b(?:we|i)(?:'ve| have| already have| do have)\s+(?:a |an |our |the )?(?:logo|brand(?:ing)?)\b/gi, t, (m) => {
    hits.push({ category: "design", label: "confirmed", value: "Logo exists (client has one)", span: { start: m.index, end: m.index + m[0].length }, question: "You have a logo. Do you also have brand colours or 2–3 reference sites you like?", key: "asset-logo" });
  });
  each(/\b(brand (?:guidelines|colou?rs|kit|book)|(?:our|my|existing|current) logo|figma(?: file| design)?|mock-?ups?|wireframes?|design files?|xd file|canva design)\b/gi, t, (m) => {
    hits.push({ category: "design", label: "confirmed", value: `Design asset: ${m[0].toLowerCase()}`, span: { start: m.index, end: m.index + m[0].length }, key: "asset-" + m[0].toLowerCase() });
  });
  each(/\b(?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9-]*\.(?:com|in|io|co|org|net|app|dev|ai|store|shop)(?:\.[a-z]{2})?(?:\/[^\s,)]*)?/gi, t, (m) => {
    hits.push({
      category: "design",
      label: "confirmed",
      value: `Reference: ${m[0]}`,
      span: { start: m.index, end: m.index + m[0].length },
      question: `What exactly do you like about ${m[0]}: the layout, the colours, or specific features?`,
      key: "ref-" + m[0].toLowerCase(),
    });
  });
}

function detectPlatforms(t: string, hits: Hit[]) {
  each(/\b(responsive|mobile[- ]friendly|mobile[- ]responsive|mobile[- ]first|works? (?:well )?on (?:mobile|phones?|all devices)|(?:mobile|phone) and (?:desktop|laptop|pc)|(?:desktop|laptop|pc) and (?:mobile|phone)|all devices|android|ios|iphone|play ?store|app ?store|both platforms|cross[- ]platform|pwa|tablets?)\b/gi, t, (m) => {
    const v = m[1].toLowerCase();
    hits.push({ category: "platforms", label: "confirmed", value: cap(v), span: { start: m.index, end: m.index + m[0].length }, key: "plat-" + v });
  });
}

function detectDeadline(t: string, hits: Hit[]) {
  const push = (m: RegExpExecArray, label: "confirmed" | "unclear" = "confirmed", note?: string, question?: string) =>
    hits.push({ category: "deadline", label, value: cap(m[0].replace(/\s+/g, " ")), span: { start: m.index, end: m.index + m[0].length }, note, question, key: "dl-" + m.index });
  const rx = [
    new RegExp(`\\b(?:by|before|until|till|on|due|deadline(?: is)?:?|launch(?:ing)? on|ready by|live by|done by|for)\\s+(?:the\\s+)?(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}(?:\\s*,?\\s*\\d{4})?|${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:\\s*,?\\s*\\d{4})?|\\d{1,2}[\\/\\-.]\\d{1,2}(?:[\\/\\-.]\\d{2,4})?|(?:this|next|coming)\\s+(?:${DAY}|week(?:end)?|month)|${DAY}|tomorrow|tonight|end of (?:the |this |next )?(?:week|month|year)|(?:mid|early|late|end)[- ](?:${MONTH}|next month|this month))\\b`, "gi"),
    new RegExp(`\\b(?:in|within|under|less than|max(?:imum)?|in about|in around)\\s+${NUMWORD}\\s+(?:working\\s+)?(?:days?|weeks?|months?|hours?)\\b`, "gi"),
    new RegExp(`\\b${NUMWORD}\\s+(?:working\\s+)?(?:days?|weeks?|months?)\\s+(?:deadline|time(?:line)?|timeframe|max(?:imum)?)\\b`, "gi"),
    new RegExp(`\\b(?:\\d{1,2}(?:st|nd|rd|th)\\s+(?:of\\s+)?${MONTH}|${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th))\\b`, "gi"),
  ];
  const taken: Span[] = [];
  for (const r of rx) {
    each(r, t, (m) => {
      const span = { start: m.index, end: m.index + m[0].length };
      if (taken.some((s) => overlaps(s, span))) return;
      taken.push(span);
      push(m);
    });
  }
  each(/\b(?:before|by|for|ahead of)\s+(?:the\s+)?(diwali|christmas|new year|sankranti|sankranthi|pongal|holi|dussehra|dasara|ugadi|eid|onam|navratri|ganesh chaturthi|raksha bandhan|independence day|republic day|valentine'?s day)\b/gi, t, (m) => {
    const span = { start: m.index, end: m.index + m[0].length };
    if (taken.some((s) => overlaps(s, span))) return;
    taken.push(span);
    push(m, "confirmed", "Tied to a festival date. Confirm whether it must be live a few days before.");
  });
  each(/\b(?:before|by|for|ahead of)\s+(?:our|my|the)\s+(launch|event|fest|opening|inauguration|grand opening|exhibition|sale|season|exam|exams|placement|interview|wedding|conference)\b/gi, t, (m) => {
    const span = { start: m.index, end: m.index + m[0].length };
    if (taken.some((s) => overlaps(s, span))) return;
    taken.push(span);
    push(m, "unclear", "Tied to an event, but the event's date isn't given.", `When exactly is the ${m[1].toLowerCase()}, and how many days before it must this be ready?`);
  });
}

function detectBudget(t: string, cls: Clause[], hits: Hit[]) {
  const money: Span[] = [];
  const add = (m: RegExpExecArray) => {
    const s = { start: m.index, end: m.index + m[0].length };
    if (!money.some((x) => overlaps(x, s))) money.push(s);
  };
  each(/(?:₹|\brs\.?\s?|\binr\s?|\$|\busd\s?|€|£)\s?\d[\d,]*(?:\.\d+)?\s?(?:k|l|lakhs?|lacs?|thousand|crore)?\b/gi, t, add);
  each(/\b\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|thousand)?\s?(?:rupees|rs\.?|inr|bucks|dollars|usd)\b/gi, t, add);
  for (const c of cls) {
    if (!/\b(budget|cost|price|pay|charge|fee|quote|spend|afford)\w*/i.test(c.text)) continue;
    each(/\b\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|thousand)\b|\b\d{4,7}\b/gi, c.text, (m) => {
      add({ ...m, index: c.start + m.index } as RegExpExecArray);
    });
  }
  // one item per clause, spanning from the first to the last amount in it
  const byClause = new Map<number, Span>();
  for (const s of money.sort((a, b) => a.start - b.start)) {
    const c = cls.find((x) => s.start >= x.start && s.start < x.end);
    const key = c ? c.start : s.start;
    const prev = byClause.get(key);
    byClause.set(key, prev ? { start: prev.start, end: s.end } : s);
  }
  for (const [, span] of byClause) {
    const before = t.slice(Math.max(0, span.start - 14), span.start);
    const hedge = before.match(/\b(around|about|approx(?:imately|\.)?|roughly|maybe|like|max(?:imum)?|upto|up to)\s*$|~\s*$/i);
    if (hedge && !/max|up\s?to/i.test(hedge[0])) {
      const amt = t.slice(span.start, span.end).replace(/\s+/g, " ");
      hits.push({ category: "budget", label: "unclear", value: `Budget is approximate ("${hedge[0].trim()} ${amt}")`, span: { start: span.start - hedge[0].length, end: span.end }, note: "An approximate figure is not a cap you can quote against.", question: `You said ${hedge[0].trim()} ${amt}. What is the exact maximum, and does it include hosting and domain?`, key: "budget-" + span.start });
      continue;
    }
    hits.push({ category: "budget", label: "confirmed", value: `Budget: ${t.slice(span.start, span.end).replace(/\s+/g, " ")}`, span, key: "budget-" + span.start });
  }
  if (byClause.size === 0) {
    each(/\bbudget\b/gi, t, (m) => {
      if (hits.some((h) => h.key === "budget-word")) return;
      hits.push({ category: "budget", label: "unclear", value: "Budget is mentioned, but no amount", span: { start: m.index, end: m.index + m[0].length }, note: "The word \"budget\" appears, but no figure or range is given.", question: "What is the budget range in numbers, and is it fixed?", key: "budget-word" });
    });
  }
}

const TECH_NAMES: Record<string, string> = { godaddy: "GoDaddy", wordpress: "WordPress", mongodb: "MongoDB", mysql: "MySQL", php: "PHP", aws: "AWS", ssl: "SSL", "nextjs": "Next.js", "next.js": "Next.js", "node.js": "Node.js", nodejs: "Node.js", postgresql: "PostgreSQL", postgres: "Postgres", ios: "iOS" };

function detectTech(t: string, hits: Hit[]) {
  // one item per clause: "Hosting on our GoDaddy domain" is one decision, not three
  const cls = clauses(t);
  const byClause = new Map<number, { span: Span; names: string[] }>();
  each(/\b(domain(?: name)?|hosting|hosted on|server|wordpress|shopify|wix|squarespace|webflow|react|next\.?js|node(?:\.?js)?|angular|vue|django|flask|laravel|php|firebase|supabase|mongodb|mysql|postgres(?:ql)?|aws|vercel|netlify|godaddy|hostinger|flutter|react native|kotlin|swift|java|python|ssl|google workspace|business email)\b/gi, t, (m) => {
    const raw = m[1].toLowerCase();
    const name = TECH_NAMES[raw] ?? (raw === "hosted on" ? "hosting" : raw);
    const c = cls.find((x) => m.index >= x.start && m.index < x.end);
    const key = c ? c.start : m.index;
    const g = byClause.get(key);
    const end = m.index + m[0].length;
    if (g) {
      g.span.end = Math.max(g.span.end, end);
      if (!g.names.some((n) => n.toLowerCase() === name.toLowerCase())) g.names.push(name);
    } else byClause.set(key, { span: { start: m.index, end }, names: [name] });
  });
  for (const [k, g] of byClause) {
    hits.push({ category: "tech", label: "confirmed", value: cap(g.names.join(", ")), span: g.span, key: "tech-" + k });
  }
}

function detectAcceptance(t: string, cls: Clause[], hits: Hit[]) {
  each(/\b(done when|complete when|finished when|must be able to|should be able to|needs? to be able to|acceptance criteria|sign[- ]?off|approv(?:e|al)|tested on|load(?:s)? (?:in|under) \d+\s?(?:s|sec|seconds)|at least \d+ (?:users|visitors|orders)|handle \d+[\d,]* (?:users|visitors|orders))\b/gi, t, (m) => {
    const c = cls.find((x) => m.index >= x.start && m.index < x.end);
    let v = c ? t.slice(m.index, Math.min(c.end, m.index + 90)) : m[0];
    v = v.replace(/[.,;\s]+$/, "");
    hits.push({ category: "acceptance", label: "confirmed", value: cap(v), span: { start: m.index, end: m.index + m[0].length }, key: "acc-" + m.index });
  });
}

function detectMaintenance(t: string, hits: Hit[]) {
  each(/\b((?:\d+|one|two|three|six|twelve)\s*(?:months?|years?|yrs?)(?: of)? (?:free )?(?:support|maintenance)|(?:support|maintenance) for (?:\d+|one|two|three|six|twelve)\s*(?:months?|years?)|maintenance|maintain(?:ing)? (?:it|the (?:site|website|app))|support after|after[- ]launch|post[- ]launch|ongoing support|monthly updates?|amc|annual maintenance|training|teach (?:me|us)|handover|hand over|source code|future updates|update it (?:myself|ourselves)|update (?:the )?\w+ (?:myself|ourselves))\b/gi, t, (m) => {
    const v = m[1].toLowerCase();
    hits.push({ category: "maintenance", label: "confirmed", value: cap(v), span: { start: m.index, end: m.index + m[0].length }, key: "maint-" + v });
  });
}

// ------------------------------------------------------------------ vague flags

export function detectVague(t: string, cls: Clause[]): VagueFlag[] {
  const flags: VagueFlag[] = [];
  for (const v of VAGUE_TERMS) {
    each(v.pattern, t, (m) => {
      const span = { start: m.index, end: m.index + m[0].length };
      if (flags.some((f) => overlaps(f.span, span))) return;
      // "quick" inside "quick enquiry form" etc. is still vague; keep it.
      const { quote } = quoteFor(t, span, cls);
      flags.push({ id: uid("f"), term: m[0], span, quote, category: v.category, why: v.why, question: v.question });
    });
  }
  return flags.sort((a, b) => a.span.start - b.span.start);
}

// ------------------------------------------------------------------ main

export function analyzeRules(request: string): { items: ReviewItem[]; flags: VagueFlag[] } {
  const t = request;
  const cls = clauses(t);
  const hits: Hit[] = [];
  detectType(t, hits);
  detectGoal(t, cls, hits);
  detectAudience(t, hits);
  detectScope(t, hits);
  detectFeatures(t, hits);
  detectContent(t, hits);
  detectDesign(t, hits);
  detectPlatforms(t, hits);
  detectDeadline(t, hits);
  detectBudget(t, cls, hits);
  detectTech(t, hits);
  detectAcceptance(t, cls, hits);
  detectMaintenance(t, hits);

  // a feature that is really a listed page (gallery, blog...) shouldn't appear twice
  const PAGE_FOR_FEATURE: Record<string, RegExp> = { "Photo gallery": /^gallery$/, "Blog / articles": /^blog$/, "Reviews / testimonials": /^(testimonials?|reviews)$/, "User dashboard": /^dashboard$/ };
  for (const [feat, rx] of Object.entries(PAGE_FOR_FEATURE)) {
    if (hits.some((h) => h.key?.startsWith("page-") && rx.test(h.key.slice(5)))) {
      const idx = hits.findIndex((h) => h.category === "features" && h.value === feat);
      if (idx >= 0) hits.splice(idx, 1);
    }
  }

  // mobile app with no OS named -> platform unclear
  const type = hits.find((h) => h.category === "type");
  if (type && type.value === "Mobile app" && !hits.some((h) => h.category === "platforms" && /android|ios|iphone|store|both|cross/i.test(h.value))) {
    hits.push({ category: "platforms", label: "unclear", value: "Mobile app, but Android / iOS not stated", span: type.span, note: "A mobile app is requested without saying which operating systems.", question: "Do you need the app on Android, iOS, or both? Should it be published on the Play Store / App Store?", key: "plat-os" });
  }

  // dedupe by key
  const seen = new Set<string>();
  const items: ReviewItem[] = [];
  for (const h of hits.sort((a, b) => a.span.start - b.span.start)) {
    const k = h.category + "|" + (h.key ?? h.value.toLowerCase());
    if (seen.has(k)) continue;
    seen.add(k);
    const { quote } = quoteFor(t, h.span, cls);
    items.push({
      id: uid(),
      category: h.category,
      label: h.label,
      text: h.value,
      quote,
      span: h.span,
      note: h.note ?? (h.label === "confirmed" ? "Stated in the request (quote verified)." : undefined),
      source: "rules",
      question: h.question,
      questionPriority: h.label === "confirmed" ? "should" : PRIORITY_BY_CATEGORY[h.category],
    });
  }

  const flags = detectVague(t, cls);
  for (const f of flags) {
    items.push({
      id: uid(),
      category: f.category,
      label: "unclear",
      text: `"${f.term}" is vague`,
      quote: f.quote,
      span: f.span,
      note: f.why,
      source: "rules",
      question: `You wrote "${f.term}". ${f.question}`,
      questionPriority: PRIORITY_BY_CATEGORY[f.category],
    });
  }
  return { items: addMissing(items), flags };
}

/** Add a Missing item for every checklist field with no evidence at all. */
export function addMissing(items: ReviewItem[]): ReviewItem[] {
  const out = items.filter((i) => !(i.label === "missing" && i.source !== "user" && !i.edited));
  for (const c of CHECKLIST) {
    if (out.some((i) => i.category === c && i.label !== "missing")) continue;
    if (out.some((i) => i.category === c && i.label === "missing")) continue;
    out.push({
      id: uid(),
      category: c,
      label: "missing",
      text: `${CATEGORY_LABEL[c]} not stated`,
      note: MISSING_QUESTION[c].why,
      source: "rules",
      question: MISSING_QUESTION[c].question,
      questionPriority: PRIORITY_BY_CATEGORY[c],
    });
  }
  return out;
}

const PRI_ORDER = { must: 0, should: 1, nice: 2 } as const;

export function buildQuestions(items: ReviewItem[]): ClientQuestion[] {
  const qs: ClientQuestion[] = [];
  const seen = new Map<string, ClientQuestion>();
  const sorted = [...items].sort((a, b) => {
    const la = a.label === "missing" ? 1 : a.label === "unclear" ? 0 : 2;
    const lb = b.label === "missing" ? 1 : b.label === "unclear" ? 0 : 2;
    return la - lb;
  });
  for (const i of sorted) {
    if (!i.question) continue;
    // a resolved (confirmed) unclear/missing item no longer needs its question,
    // but confirmed items may carry a follow-up question.
    const pri = i.label === "confirmed" ? "should" : i.questionPriority ?? PRIORITY_BY_CATEGORY[i.category];
    // one generic question per category + vague-term family
    const base = i.question.replace(/^You wrote "[^"]+"\. /, "");
    const k = i.category + "|" + base;
    const ex = seen.get(k);
    if (ex) {
      const term = i.question.match(/^You wrote "([^"]+)"/)?.[1];
      if (term && !ex.text.includes(`"${term}"`)) ex.text = ex.text.replace(/^You wrote ("[^"]+"(?:, "[^"]+")*)/, `You wrote $1, "${term}"`);
      continue;
    }
    const q: ClientQuestion = {
      id: uid("q"),
      priority: pri,
      text: i.question,
      category: i.category,
      reason: i.label === "missing" ? "Missing" : i.label === "unclear" ? "Unclear" : "Follow-up",
    };
    seen.set(k, q);
    qs.push(q);
  }
  return qs.sort((a, b) => PRI_ORDER[a.priority] - PRI_ORDER[b.priority] || CHECKLIST.indexOf(a.category) - CHECKLIST.indexOf(b.category));
}

export function buildDeliverables(items: ReviewItem[]): Deliverable[] {
  const d: Deliverable[] = [];
  const conf = (c: Category) => items.filter((i) => i.category === c && i.label === "confirmed");
  const type = conf("type")[0];
  const responsive = conf("platforms").some((p) => /responsive|mobile|devices/i.test(p.text));
  if (type) d.push({ id: uid("d"), text: `${type.text}${responsive && /website|store|page|web/i.test(type.text) ? " (responsive, mobile + desktop)" : ""}`, status: "confirmed", quote: type.quote });
  else d.push({ id: uid("d"), text: "Product type (website / web app / mobile app): To be confirmed", status: "tbc" });

  const pages = conf("scope");
  const named = pages.filter((p) => /page$/i.test(p.text));
  const count = pages.find((p) => /^\S+ (page|screen|section)s?$/i.test(p.text) && !/page$/i.test(p.text.split(" ")[0]));
  for (const p of named) d.push({ id: uid("d"), text: p.text, status: "confirmed", quote: p.quote });
  if (count && !/page$/.test(count.text)) d.push({ id: uid("d"), text: `${count.text} in total${named.length ? "" : " (page names: To be confirmed)"}`, status: named.length ? "confirmed" : "tbc", quote: count.quote });
  if (!pages.length) d.push({ id: uid("d"), text: "Page / screen list: To be confirmed", status: "tbc" });

  for (const f of conf("features")) d.push({ id: uid("d"), text: f.text, status: "confirmed", quote: f.quote });
  if (!conf("features").length) d.push({ id: uid("d"), text: "Feature list: To be confirmed", status: "tbc" });

  const content = conf("content")[0];
  if (content && /developer/i.test(content.text)) d.push({ id: uid("d"), text: "Content writing / asset creation", status: "confirmed", quote: content.quote });
  if (!content) d.push({ id: uid("d"), text: "Content (text, images, logo): owner To be confirmed", status: "tbc" });

  const tech = conf("tech").map((x) => x.text.toLowerCase()).join(" ");
  if (/domain|hosting|host/.test(tech)) d.push({ id: uid("d"), text: "Domain / hosting setup", status: "confirmed", quote: conf("tech").find((x) => /domain|host/i.test(x.text))?.quote });
  d.push({ id: uid("d"), text: "Deployment to a live URL", status: /domain|hosting|host|vercel|netlify/.test(tech) ? "confirmed" : "tbc" });
  const maint = conf("maintenance")[0];
  d.push({ id: uid("d"), text: maint ? `Post-launch: ${maint.text.toLowerCase()}` : "Post-launch support / handover: To be confirmed", status: maint ? "confirmed" : "tbc", quote: maint?.quote });
  return d;
}

const BRIEF_ORDER: Category[] = ["type", "goal", "audience", "scope", "features", "content", "design", "platforms", "deadline", "budget", "tech", "acceptance", "maintenance"];

/** Item text without a leading label that repeats its category ("Budget: 40k INR" under Budget → "40k INR"). */
export function itemText(category: Category, text: string): string {
  const lab = CATEGORY_LABEL[category].toLowerCase();
  return text.replace(/^([A-Za-z ]+):\s+/, (m0, w: string) => (lab.startsWith(w.toLowerCase().trim()) ? "" : m0));
}

export function buildBrief(items: ReviewItem[]): BriefField[] {
  return BRIEF_ORDER.map((c) => {
    const conf = items.filter((i) => i.category === c && i.label === "confirmed");
    const unclear = items.filter((i) => i.category === c && i.label === "unclear");
    if (conf.length) {
      let parts = conf.map((i) => itemText(c, i.text));
      if (c === "scope") {
        // "5 pages: Home, Menu, About" instead of "Home page; Menu page; ...; 5 pages"
        const named = parts.filter((p) => / page$/.test(p)).map((p) => p.replace(/ page$/, ""));
        const count = parts.find((p) => /^\S+ (pages|screens|sections)$/.test(p));
        const rest = parts.filter((p) => !/ page$/.test(p) && p !== count);
        if (named.length) parts = [`${count ?? named.length + " pages"}: ${named.join(", ")}`, ...rest];
      }
      let value = parts.join("; ");
      if (unclear.length) value += `  (also unclear: ${unclear.map((u) => (u.text.match(/^"([^"]+)"/)?.[0] ?? u.text)).join(", ")})`;
      return { key: c, label: CATEGORY_LABEL[c], value, tbc: false };
    }
    const said = (u: ReviewItem) => {
      const term = u.text.match(/^"([^"]+)" is vague/)?.[1];
      if (term) return `"${term}"`;
      if (u.quote && u.quote.length <= 50) return `"${u.quote}"`;
      return u.text;
    };
    const hint = unclear.length ? ` (client said ${unclear.map(said).join(", ")})` : "";
    return { key: c, label: CATEGORY_LABEL[c], value: `To be confirmed${hint}`, tbc: true };
  });
}

export function makeTitle(items: ReviewItem[]): string {
  const type = items.find((i) => i.category === "type" && i.label === "confirmed")?.text;
  const biz = items.find((i) => i.category === "goal" && /^Built for the client's /.test(i.text))?.text.replace("Built for the client's ", "");
  if (type && biz) return `${type} for a ${biz}`;
  if (type) return `${type} project brief`;
  if (biz) return `Project for a ${biz}`;
  const loose = items.find((i) => i.category === "type")?.text;
  if (loose && loose.length < 40) return `${loose.replace(/^"([^"]+)" is vague$/, "$1")} project brief`;
  return "Project brief";
}

export function finalize(request: string, items: ReviewItem[], flags: VagueFlag[], engine: Analysis["engine"]): Analysis {
  const withMissing = addMissing(items);
  return {
    request,
    items: withMissing,
    flags,
    questions: buildQuestions(withMissing),
    deliverables: buildDeliverables(withMissing),
    brief: buildBrief(withMissing),
    title: makeTitle(withMissing),
    engine,
    createdAt: new Date().toISOString(),
  };
}

export function analyzeLocal(request: string): Analysis {
  const t0 = Date.now();
  const { items, flags } = analyzeRules(request);
  return finalize(request, items, flags, { rules: true, ai: "off", aiAdded: 0, aiDowngraded: 0, aiRejected: 0, ms: Date.now() - t0 });
}

// ------------------------------------------------------------------ export

const PRI_LABEL = { must: "Must ask", should: "Should ask", nice: "Nice to know" } as const;

export function questionsText(qs: ClientQuestion[], style: "whatsapp" | "email" = "whatsapp"): string {
  const lines: string[] = [];
  if (style === "email") {
    lines.push("Hi,", "", "Thanks for the details. Before I share a quote and timeline, could you help me with a few points?", "");
  } else {
    lines.push("Hi! Before I start, a few quick questions:", "");
  }
  let n = 1;
  for (const p of ["must", "should", "nice"] as const) {
    const group = qs.filter((q) => q.priority === p);
    if (!group.length) continue;
    if (style === "email") lines.push(`${PRI_LABEL[p]}:`);
    else lines.push(`*${PRI_LABEL[p]}*`);
    for (const q of group) lines.push(`${n++}. ${q.text}`);
    lines.push("");
  }
  lines.push(style === "email" ? "Once I have these, I'll send a written brief for your approval.\n\nThanks!" : "Once I have these I'll send you a written brief to approve. Thanks!");
  return lines.join("\n");
}

export function briefMarkdown(a: Pick<Analysis, "title" | "request" | "brief" | "deliverables" | "items" | "questions">): string {
  const L: string[] = [];
  L.push(`# ${a.title}`, "", "## Original request", "", ...a.request.split("\n").map((l) => `> ${l}`), "");
  L.push("## Draft brief", "");
  for (const f of a.brief) L.push(`- **${f.label}:** ${f.value}`);
  L.push("", "## Deliverables checklist", "");
  for (const d of a.deliverables) L.push(`- [${d.done ? "x" : " "}] ${d.text}${d.status === "tbc" && !/to be confirmed/i.test(d.text) ? " _(to be confirmed)_" : ""}`);
  const conf = a.items.filter((i) => i.label === "confirmed");
  const unc = a.items.filter((i) => i.label === "unclear");
  const mis = a.items.filter((i) => i.label === "missing");
  L.push("", "## Review", "", `### Confirmed (${conf.length})`, "");
  const bare = (i: ReviewItem) => itemText(i.category, i.text);
  const src = (i: ReviewItem) => (i.reply ? `, client reply: "${i.reply.quote}"` : i.quote ? `, source: "${i.quote}"` : "");
  const v = quoteVerdict(a.items);
  L.splice(2, 0, `**Clarity ${v.score}% · ${VERDICT_LABEL[v.verdict]}**${v.blockers.length ? ` (blocking: ${v.blockers.join(", ")})` : ""}`, "");
  for (const i of conf) L.push(`- ${CATEGORY_LABEL[i.category]}: ${bare(i)}${src(i)}`);
  L.push("", `### Unclear (${unc.length})`, "");
  for (const i of unc) L.push(`- ${CATEGORY_LABEL[i.category]}: ${bare(i)}${src(i)}${i.note ? `. ${i.note}` : ""}`);
  L.push("", `### Missing (${mis.length})`, "");
  for (const i of mis) L.push(`- ${i.text}`);
  L.push("", "## Questions for the client", "");
  let n = 1;
  for (const p of ["must", "should", "nice"] as const) {
    const g = a.questions.filter((q) => q.priority === p);
    if (!g.length) continue;
    L.push(`**${PRI_LABEL[p]}**`, "");
    for (const q of g) L.push(`${n++}. ${q.text}`);
    L.push("");
  }
  L.push("---", "_Generated with BriefReady. Confirmed items are backed by a quote from the original request; everything else is To be confirmed._");
  return L.join("\n");
}


// ------------------------------------------------------------------ Upgrade 1: clarification loop

/**
 * Apply a client's reply to an existing analysis.
 * The reply runs through the same rules engine. Every quote is verified against the REPLY text
 * (not the original request), so nothing is ever Confirmed without the client's own words.
 * Missing / Unclear items in a category the reply answers move to Confirmed; their questions drop away.
 */
const SINGLE_VALUE = new Set<Category>(["budget", "deadline", "type"]);

export function applyReply(a: Analysis, replyText: string): { analysis: Analysis; change: ReplyChange } {
  const text = (replyText ?? "").trim();
  const reply: ClientReply = { id: uid("r"), text, at: new Date().toISOString() };
  const change: ReplyChange = { replyId: reply.id, at: reply.at, moved: [], added: [], replaced: [], stillUnclear: [], answered: 0 };
  if (text.length < 2) return { analysis: a, change };

  const found = analyzeRules(text).items.filter((i) => i.label !== "missing" && i.quote && text.includes(i.quote));
  const confirmedCats = new Set(found.filter((i) => i.label === "confirmed").map((i) => i.category));

  let items = [...a.items];
  const fromReply = (i: ReviewItem, label: Label, prev?: Label): ReviewItem => ({
    ...i,
    id: uid("r"),
    label,
    span: undefined, // the span points into the reply, not the request
    reply: { id: reply.id, quote: i.quote! },
    prevLabel: prev,
    note: label === "confirmed" ? "Confirmed by the client's reply (quote verified)." : i.note,
  });

  for (const cat of Array.from(confirmedCats)) {
    const open = items.filter((i) => i.category === cat && i.label !== "confirmed");
    const prev: Label | undefined = open.some((i) => i.label === "missing") ? "missing" : open.length ? "unclear" : undefined;
    const answers = found.filter((i) => i.category === cat && i.label === "confirmed");
    if (SINGLE_VALUE.has(cat)) {
      // a new budget / deadline / type replaces the old one instead of sitting beside it
      const old = items.filter((i) => i.category === cat && i.label === "confirmed" && i.source !== "user");
      const ans = answers[0];
      if (old.length && ans && !old.some((o) => o.text.toLowerCase() === ans.text.toLowerCase())) {
        items = items.filter((i) => !old.includes(i));
        change.replaced.push({ category: cat, before: old.map((o) => o.text).join("; "), after: ans.text, quote: ans.quote! });
        items.push(fromReply(ans, "confirmed", "confirmed"));
        answers.splice(0, answers.length);
      }
    }
    // only drop rules-made open items; anything the user typed in stays for them to judge
    items = items.filter((i) => !(i.category === cat && i.label !== "confirmed" && i.source !== "user"));
    for (const ans of answers) {
      const dup = items.some((i) => i.category === cat && i.label === "confirmed" && i.text.toLowerCase() === ans.text.toLowerCase());
      if (dup) continue;
      items.push(fromReply(ans, "confirmed", prev));
      if (prev) change.moved.push({ category: cat, from: prev, to: "confirmed", text: ans.text, quote: ans.quote! });
      else change.added.push({ category: cat, text: ans.text, quote: ans.quote! });
    }
  }
  // hedged or vague answers stay Unclear, now quoting the reply
  for (const u of found.filter((i) => i.label === "unclear")) {
    if (confirmedCats.has(u.category)) continue;
    const prev = items.find((i) => i.category === u.category && i.label === "missing" && i.source !== "user");
    // the newer hedge replaces older open rules items in that category
    items = items.filter((i) => !(i.category === u.category && i.label !== "confirmed" && i.source !== "user"));
    items.push(fromReply(u, "unclear", prev ? "missing" : "unclear"));
    change.stillUnclear.push({ category: u.category, text: u.text, quote: u.quote! });
    if (prev) change.moved.push({ category: u.category, from: "missing", to: "unclear", text: u.text, quote: u.quote! });
  }

  const f = finalize(a.request, items, a.flags, a.engine);
  change.answered = Math.max(0, a.questions.filter((q) => !q.id.startsWith("u")).length - f.questions.length);
  const analysis: Analysis = {
    ...a,
    items: f.items,
    questions: [...f.questions, ...a.questions.filter((q) => q.id.startsWith("u"))],
    deliverables: [
      ...f.deliverables.map((d) => ({ ...d, done: a.deliverables.find((o) => o.text === d.text)?.done })),
      ...a.deliverables.filter((d) => d.id.startsWith("u")),
    ],
    brief: f.brief.map((b) => a.brief.find((o) => o.key === b.key && o.edited) ?? b),
    title: a.title === "Project brief" ? f.title : a.title,
    replies: [...(a.replies ?? []), reply],
    lastChange: change,
    versions: (a.versions?.length ? a.versions : pushVersion(a, "analyse").versions) ?? [],
  };
  return { analysis: pushVersion(analysis, "reply", text.slice(0, 60)), change };
}


// ------------------------------------------------------------------ clarity score

/** Share of the 13 checklist fields that are Confirmed (any confirmed item in the category), 0-100. */
export function clarityScore(items: ReviewItem[]): number {
  const n = CHECKLIST.filter((c) => items.some((i) => i.category === c && i.label === "confirmed")).length;
  return Math.round((n / CHECKLIST.length) * 100);
}

// ------------------------------------------------------------------ Upgrade 2: versions and scope diff

const MAX_VERSIONS = 20;

export function pushVersion(a: Analysis, reason: BriefVersion["reason"], note?: string): Analysis {
  const prev = a.versions ?? [];
  const n = (prev[prev.length - 1]?.n ?? 0) + 1;
  const v: BriefVersion = { n, at: new Date().toISOString(), reason, note, items: a.items.map((i) => ({ ...i })), brief: a.brief.map((b) => ({ ...b })), score: clarityScore(a.items) };
  let versions = [...prev, v];
  // keep the first version (the original request) and the newest ones
  if (versions.length > MAX_VERSIONS) versions = [versions[0], ...versions.slice(versions.length - MAX_VERSIONS + 1)];
  return { ...a, versions };
}

const catStatus = (items: ReviewItem[], c: Category): Label =>
  items.some((i) => i.category === c && i.label === "confirmed") ? "confirmed" : items.some((i) => i.category === c && i.label === "unclear") ? "unclear" : "missing";

const SCOPE_CATS: Category[] = ["type", "scope", "features", "platforms", "deadline", "budget"];

export function diffVersions(a: BriefVersion, b: BriefVersion): VersionDiff {
  const changes: CategoryDiff[] = [];
  const confirmedTexts = (items: ReviewItem[], c: Category) => new Map(items.filter((i) => i.category === c && i.label === "confirmed").map((i) => [i.text.trim().toLowerCase(), i.text.trim()]));
  for (const c of [...CHECKLIST, "general" as Category]) {
    const A = confirmedTexts(a.items, c);
    const B = confirmedTexts(b.items, c);
    const added = Array.from(B.keys()).filter((k) => !A.has(k)).map((k) => B.get(k)!);
    const removed = Array.from(A.keys()).filter((k) => !B.has(k)).map((k) => A.get(k)!);
    const sa = catStatus(a.items, c);
    const sb = catStatus(b.items, c);
    const status = c !== "general" && sa !== sb ? { from: sa, to: sb } : null;
    if (added.length || removed.length || status) changes.push({ category: c, added, removed, status });
  }
  const get = (c: Category) => changes.find((x) => x.category === c);
  const isPage = (t: string) => /\b(page|screen|section)s?\b/i.test(t);
  const parts: string[] = [];
  const sc = get("scope");
  const pagesDelta = sc ? sc.added.filter(isPage).length - sc.removed.filter(isPage).length : 0;
  const ft = get("features");
  const featDelta = ft ? ft.added.length - ft.removed.length : 0;
  const fmt = (n: number, w: string) => `${n > 0 ? "+" : ""}${n} ${w}${Math.abs(n) === 1 ? "" : "s"}`;
  if (pagesDelta) parts.push(fmt(pagesDelta, "page"));
  if (featDelta) parts.push(fmt(featDelta, "feature"));
  for (const c of ["budget", "deadline", "platforms", "type"] as Category[]) {
    const d = get(c);
    if (d && (d.added.length || d.removed.length)) parts.push(`${CATEGORY_LABEL[c].toLowerCase()} ${d.removed.length ? "changed" : "set"}`);
  }
  const scopeChanged = changes.some((d) => SCOPE_CATS.includes(d.category) && (d.added.length || d.removed.length));
  const grew = pagesDelta + featDelta;
  const head = !scopeChanged ? "No scope change" : grew > 0 ? "Scope grew" : grew < 0 ? "Scope shrank" : "Scope changed";
  return { from: a.n, to: b.n, changes, scopeChanged, summary: parts.length ? `${head}: ${parts.join(", ")}` : head, scoreDelta: b.score - a.score };
}


// ------------------------------------------------------------------ Upgrade 3: Safe to quote?

export type Verdict = "safe" | "caveats" | "not";
export const VERDICT_LABEL: Record<Verdict, string> = { safe: "Safe to quote", caveats: "Quote with caveats", not: "Not safe to quote" };
const QUOTE_KEYS: Category[] = ["scope", "budget", "deadline"];

/**
 * Score = Confirmed checklist fields / 13. "Safe to quote" needs >= 85% AND scope, budget and deadline
 * Confirmed with nothing in them still Unclear. 60-84% (or a key field open) = caveats; below 60 = not safe.
 */
export function quoteVerdict(items: ReviewItem[]): { score: number; verdict: Verdict; blockers: string[] } {
  const score = clarityScore(items);
  const blockers = QUOTE_KEYS.filter(
    (c) => !items.some((i) => i.category === c && i.label === "confirmed") || items.some((i) => i.category === c && i.label === "unclear")
  ).map((c) => CATEGORY_LABEL[c]);
  const verdict: Verdict = score >= 85 && blockers.length === 0 ? "safe" : score >= 60 ? "caveats" : "not";
  return { score, verdict, blockers };
}
