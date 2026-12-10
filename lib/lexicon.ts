import type { Category } from "./types";

export interface VagueTerm {
  pattern: RegExp;
  category: Category;
  why: string;
  question: string;
}

/**
 * Words and phrases that sound like requirements but mean different things to
 * different people. Each one gets flagged with why it is ambiguous and the
 * question that resolves it.
 */
export const VAGUE_TERMS: VagueTerm[] = [
  // ---- time
  { pattern: /\bas soon as possible\b|\basap\b/gi, category: "deadline", why: "Not a date. \"ASAP\" means tomorrow to one person and next month to another.", question: "What is the exact date you need it live, and is that date fixed or flexible?" },
  { pattern: /\b(very |really |super )?(quickly|quick|soon|urgent(ly)?|immediately|right away|at the earliest|in no time|shortly)\b/gi, category: "deadline", why: "A speed word, not a deadline. Nothing can be planned or priced against it.", question: "What date do you need this by, and is there an event or launch tied to that date?" },
  { pattern: /\b(fast|speedy|lightning[- ]fast)\b/gi, category: "general", why: "\"Fast\" could mean delivered quickly or loads quickly. Neither has a number.", question: "By \"fast\", do you mean a quick delivery date (which date?) or a site that loads quickly (how quickly)?" },
  // ---- money
  { pattern: /\b(cheap|cheaply|affordable|low[- ]budget|low[- ]cost|budget[- ]friendly|reasonable (price|cost|rate)|not too expensive|minimal cost|inexpensive|economical)\b/gi, category: "budget", why: "A price feeling, not a number. It can't be compared with a quote.", question: "What budget range do you have in mind (for example ₹10k–20k), and does it include hosting and domain?" },
  // ---- look and feel
  { pattern: /\b(modern|clean|sleek|beautiful|attractive|nice[- ]looking|nice|stylish|elegant|premium|fancy|trendy|aesthetic|eye[- ]catching|catchy|cool|classy|professional[- ]looking|professional|minimal(istic)?|unique|creative|vibrant|colou?rful|cute)\b/gi, category: "design", why: "A taste word. Everyone pictures something different, so it has to be anchored to references.", question: "Can you share 2–3 websites or apps whose look you like, plus your brand colours and logo?" },
  // ---- usability / quality
  { pattern: /\b(user[- ]friendly|easy to use|easy[- ]to[- ]use|simple|intuitive|smooth|seamless|interactive|dynamic|engaging)\b/gi, category: "general", why: "A quality, not a feature. It doesn't say what the user should be able to do or how success is judged.", question: "Who will use it, and what are the 2–3 things they must be able to do without help?" },
  { pattern: /\b(high[- ]quality|good quality|best|top[- ]notch|world[- ]class|perfect|amazing|awesome)\b/gi, category: "acceptance", why: "A judgement with no measure. Nobody can tell when it has been reached.", question: "How will you decide the work is finished and approved? What has to work for you to sign off?" },
  { pattern: /\b(scalable|secure|robust|fast[- ]loading|seo[- ]friendly|seo optimi[sz]ed|optimi[sz]ed)\b/gi, category: "tech", why: "A technical quality with no target number (users, load time, ranking goal).", question: "What does this need to handle: how many visitors or users, and any specific speed, security or SEO target?" },
  { pattern: /\b(advanced|smart|ai[- ]powered|next[- ]level|innovative|feature[- ]rich|cutting[- ]edge)\b/gi, category: "features", why: "Sounds like a feature but names none.", question: "Which specific smart or advanced features do you expect? Please list them." },
  // ---- scope
  { pattern: /\b(all (the )?(basic |necessary |required |important |standard )?features|everything( needed)?|all (the )?(pages|sections)( needed)?|basic features|standard features|necessary features|necessary pages|proper website|full website|complete website|whatever is needed|etc\.?|and so on|and more|some (pages|features|sections)|a few (pages|features|sections)|few pages|many (pages|features)|various (pages|features|sections)|other (pages|features|stuff|things))/gi, category: "scope", why: "An open-ended scope. The list of what's included isn't written down, so it can grow without limit.", question: "Can you list every page and feature you expect? Anything not on the list will be treated as extra." },
  { pattern: /\b(like|similar to|same as|inspired by|just like|kind of like|something like)\s+(amazon|flipkart|swiggy|zomato|airbnb|uber|ola|instagram|facebook|whatsapp|netflix|youtube|linkedin|myntra|meesho|apple|google|spotify|twitter|x\.com|shopify|notion|canva|zepto|blinkit|paytm|phonepe|bookmyshow|makemytrip|olx)\b/gi, category: "scope", why: "A comparison to a product built by large teams over years. Which parts of it are actually needed?", question: "Which specific parts of that product do you want (for example search, cart, reviews)? List the must-haves for version one." },
];

export const PRIORITY_BY_CATEGORY: Record<Category, "must" | "should" | "nice"> = {
  type: "must",
  scope: "must",
  features: "must",
  deadline: "must",
  budget: "must",
  goal: "should",
  audience: "should",
  content: "should",
  design: "should",
  platforms: "should",
  acceptance: "should",
  general: "should",
  tech: "nice",
  maintenance: "nice",
};

export const CATEGORY_LABEL: Record<Category, string> = {
  type: "Project type",
  goal: "Goal / purpose",
  audience: "Target users",
  scope: "Pages / screens (scope)",
  features: "Features",
  content: "Content & assets",
  design: "Design direction",
  platforms: "Platforms / devices",
  deadline: "Deadline",
  budget: "Budget",
  tech: "Tech, domain & hosting",
  acceptance: "Done / acceptance criteria",
  maintenance: "Support after launch",
  general: "General",
};

/** What to ask when a checklist field is completely absent from the request. */
export const MISSING_QUESTION: Record<Category, { question: string; why: string }> = {
  type: { question: "What exactly should be built: a website, a web app, or a mobile app (Android/iOS)?", why: "The request never says what kind of product this is." },
  goal: { question: "What is the main goal: what should this help you or your customers achieve?", why: "No purpose is stated, so features can't be prioritised." },
  audience: { question: "Who will use it (customers, students, staff, admins), and roughly how many?", why: "No users are named." },
  scope: { question: "Which pages or screens do you need? Please list them (for example Home, About, Services, Contact).", why: "No pages or screens are listed, so the size of the job is unknown." },
  features: { question: "What should users be able to do on it (for example contact form, booking, payments, login)?", why: "No functionality is described." },
  content: { question: "Who will provide the text, photos and logo, and when will they be ready?", why: "Nobody is named as responsible for content." },
  design: { question: "Do you have brand colours, a logo, or 2–3 reference sites you like?", why: "No design direction or references are given." },
  platforms: { question: "Must it work on mobile phones, desktop, or both? Is an Android/iOS app needed?", why: "Target devices aren't stated." },
  deadline: { question: "What is the deadline, and is it a fixed date?", why: "No deadline is given." },
  budget: { question: "What is your budget range for this project?", why: "No budget is mentioned." },
  tech: { question: "Do you already have a domain and hosting, or should those be set up and included?", why: "Domain, hosting and handover aren't mentioned." },
  acceptance: { question: "How will you decide it's finished? What must work for you to approve the final version?", why: "No definition of done or approval step is stated." },
  maintenance: { question: "Will you need updates or support after launch? If so, for how long?", why: "Post-launch support isn't mentioned." },
  general: { question: "Is there anything else that must be included?", why: "" },
};
