export type DemoTab = "Dashboard" | "Members" | "Follow-ups" | "Attendance";
export type DemoMemberStatus = "Active" | "Expiring" | "Expired";
export type MessageLanguage = "English" | "Hindi" | "Marathi";
export type ProfileSubTab = "Overview" | "Payments" | "Attendance";

export interface DemoMember {
  id: number;
  name: string;
  plan: string;
  status: DemoMemberStatus;
  due: number;
  present: boolean;
  visits: number;
  branch: "Main Branch" | "Baner";
  contacted: boolean;
}

export const INITIAL_DEMO_MEMBERS: readonly DemoMember[] = [
  {
    id: 1,
    name: "Harsh Deshmukh",
    plan: "Quarterly",
    status: "Expiring",
    due: 500,
    present: false,
    visits: 18,
    branch: "Main Branch",
    contacted: false,
  },
  {
    id: 2,
    name: "Aarav Kulkarni",
    plan: "Annual",
    status: "Active",
    due: 0,
    present: true,
    visits: 22,
    branch: "Main Branch",
    contacted: false,
  },
  {
    id: 3,
    name: "Sneha Patil",
    plan: "Monthly",
    status: "Active",
    due: 0,
    present: false,
    visits: 14,
    branch: "Main Branch",
    contacted: false,
  },
  {
    id: 4,
    name: "Rohan Joshi",
    plan: "Monthly",
    status: "Expired",
    due: 1500,
    present: false,
    visits: 9,
    branch: "Baner",
    contacted: false,
  },
  {
    id: 5,
    name: "Priya Sharma",
    plan: "Quarterly",
    status: "Expiring",
    due: 800,
    present: false,
    visits: 17,
    branch: "Baner",
    contacted: false,
  },
  {
    id: 6,
    name: "Vikram Nair",
    plan: "Annual",
    status: "Active",
    due: 0,
    present: true,
    visits: 21,
    branch: "Baner",
    contacted: false,
  },
] as const;

export const DEMO_TABS: readonly DemoTab[] = [
  "Dashboard",
  "Members",
  "Follow-ups",
  "Attendance",
] as const;

export const DEMO_BRANCHES = ["All branches", "Main Branch", "Baner"] as const;

export const NAV_LINKS = [
  { href: "#demo", label: "Live demo" },
  { href: "#migration", label: "Quick migration" },
  { href: "#features", label: "Features" },
  { href: "#pricing", label: "Pricing" },
  { href: "#services", label: "Our services" },
] as const;

export interface PricingPlan {
  id: "starter" | "pro";
  eyebrow: string;
  name: string;
  price: number | null;
  desc: string;
  featured: boolean;
  items: readonly string[];
}

export const PRICING_PLANS: readonly PricingPlan[] = [
  {
    id: "starter",
    eyebrow: "GET STARTED",
    name: "Starter",
    price: 999,
    desc: "For independent gyms.",
    featured: false,
    items: [
      "Members & membership plans",
      "Manual payments & dues",
      "Attendance & follow-ups",
      "Expenses & reports",
      "Assisted migration & support",
    ],
  },
  {
    id: "pro",
    eyebrow: "GROW YOUR BUSINESS",
    name: "Pro",
    price: null,
    desc: "For growing gym businesses.",
    featured: true,
    items: [
      "Everything in Starter",
      "Multi-branch management",
      "Branch-wise reporting",
      "Staff management",
      "Advanced follow-ups & priority support",
    ],
  },
] as const;

export interface RoadmapItem {
  id: string;
  icon: "bolt" | "spark" | "card" | "users" | "qr" | "mobile";
  title: string;
  desc: string;
}

export const ROADMAP_ITEMS: readonly RoadmapItem[] = [
  {
    id: "automation",
    icon: "bolt",
    title: "GymApra Automation",
    desc: "Automatic reminders and communication workflows.",
  },
  {
    id: "intelligence",
    icon: "spark",
    title: "Gym Intelligence",
    desc: "AI-assisted insights into retention and revenue.",
  },
  {
    id: "razorpay",
    icon: "card",
    title: "Razorpay Payments",
    desc: "Online membership payments and renewals.",
  },
  {
    id: "portal",
    icon: "users",
    title: "Member Portal",
    desc: "A dedicated member experience.",
  },
  {
    id: "qr",
    icon: "qr",
    title: "QR Attendance",
    desc: "Self-service member check-ins.",
  },
  {
    id: "mobile",
    icon: "mobile",
    title: "Native Mobile App",
    desc: "Dedicated mobile app experience.",
  },
] as const;

export interface FaqEntry {
  question: string;
  answer: string;
}

export const FAQ_ITEMS: readonly FaqEntry[] = [
  {
    question: "Can you help move my existing records?",
    answer:
      "Yes. Contact our team to arrange assisted migration. We help prepare registers or spreadsheets and guide you through reviewing and importing your CSV member data. In-person Pune visits are subject to location and appointment availability.",
  },
  {
    question: "How do I start?",
    answer:
      "Create your account, set up your membership plans, and start managing members. Contact us for migration assistance whenever needed.",
  },
  {
    question: "Can I use GymApra on my phone?",
    answer:
      "GymApra is designed as a responsive web application for phone, tablet, and desktop browsers. Native mobile apps are planned separately.",
  },
  {
    question: "How are payments recorded?",
    answer:
      "Record cash, UPI, card, or bank transfers manually after checking the payment. GymApra does not process online transactions directly; online payments are planned separately.",
  },
  {
    question: "Are WhatsApp reminders automatic?",
    answer:
      "Current follow-ups use manually triggered message templates and call actions. Automated reminders are planned as a future add-on.",
  },
  {
    question: "Can I manage more than one branch?",
    answer:
      "Multi-branch workspace management and branch-scoped staff permissions are part of the platform. Contact us to confirm plan entitlements for your locations.",
  },
  {
    question: "Do you provide marketing and website services?",
    answer:
      "Yes, you can enquire about Meta Ads management, custom gym websites, and social media management. Growth services are quoted separately from software subscriptions.",
  },
] as const;

export interface GrowthServiceItem {
  id: string;
  icon: "chart" | "globe" | "message";
  title: string;
  desc: string;
  image: string;
  alt: string;
  ctaLabel: string;
  whatsappMessage: string;
}

export const GROWTH_SERVICES: readonly GrowthServiceItem[] = [
  {
    id: "ads",
    icon: "chart",
    title: "Meta Ads Management",
    desc: "Local lead-generation campaigns and performance reporting.",
    image: "/images/services/meta-ads-management.webp",
    alt: "Performance analytics dashboard for local Meta Ads lead-generation campaigns",
    ctaLabel: "Quote your budget",
    whatsappMessage:
      "Hi GymApra, I'm interested in Meta Ads Management for my gym. I'd like to discuss my requirements and budget.",
  },
  {
    id: "web",
    icon: "globe",
    title: "Custom Gym Websites",
    desc: "Mobile-first websites that showcase your gym and capture enquiries.",
    image: "/images/services/custom-gym-websites.webp",
    alt: "Mobile-first custom gym website showcased across desktop, tablet, and smartphone screens",
    ctaLabel: "Quote your budget",
    whatsappMessage:
      "Hi GymApra, I'm interested in Custom Gym Websites for my gym. I'd like to discuss my requirements and budget.",
  },
  {
    id: "social",
    icon: "message",
    title: "Social Media Management",
    desc: "Branded posts, reels, and promotional creatives.",
    image: "/images/services/social-media-management.webp",
    alt: "Social media platforms used for branded gym posts, reels, and promotional creatives",
    ctaLabel: "Quote your budget",
    whatsappMessage:
      "Hi GymApra, I'm interested in Social Media Management for my gym. I'd like to discuss my requirements and budget.",
  },
] as const;

export function formatMoneyINR(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}

export function getInitials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("");
}
