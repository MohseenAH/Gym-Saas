import React from "react";
import Image from "next/image";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Building2,
  Camera,
  Check,
  CreditCard,
  FileSpreadsheet,
  Globe,
  Headset,
  LayoutDashboard,
  MapPin,
  MessageSquare,
  Phone,
  Play,
  QrCode,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import {
  GROWTH_SERVICES,
  INITIAL_DEMO_MEMBERS,
  PRICING_PLANS,
  ROADMAP_ITEMS,
  getInitials,
} from "@/lib/landing/landing-data";
import {
  DemoStatusPill,
  LandingChart,
  LandingMiniBars,
} from "@/components/landing/landing-charts";
import { LandingBrand } from "@/components/landing/landing-brand";
import { LandingFaq } from "@/components/landing/landing-faq";
import { LandingInteractiveDemo } from "@/components/landing/landing-interactive-demo";
import {
  ContactDialogTrigger,
  DemoJumpLink,
  MagneticActionLink,
  SpotlightFeatureArticle,
} from "@/components/landing/landing-chrome";

function SectionHeading({
  tag,
  title,
  sub,
}: {
  tag: string;
  title: string;
  sub?: string;
}) {
  return (
    <div className="ga-section-heading ga-reveal">
      <span className="ga-eyebrow">{tag}</span>
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
    </div>
  );
}

const ROADMAP_ICONS = {
  bolt: <Zap size={24} aria-hidden="true" />,
  spark: <Sparkles size={24} aria-hidden="true" />,
  card: <CreditCard size={24} aria-hidden="true" />,
  users: <Users size={24} aria-hidden="true" />,
  qr: <QrCode size={24} aria-hidden="true" />,
  mobile: <Smartphone size={24} aria-hidden="true" />,
};

const SERVICE_ICONS = {
  chart: <BarChart3 size={18} aria-hidden="true" />,
  globe: <Globe size={18} aria-hidden="true" />,
  message: <MessageSquare size={18} aria-hidden="true" />,
};

export function LandingHeroSection() {
  return (
    <section className="ga-hero" id="top">
      <div className="ga-grid-background" aria-hidden="true">
        <div className="ga-hero-aura" />
        <div className="ga-grid-drift" />
        <div className="ga-grid-trail ga-trail-one" />
        <div className="ga-grid-trail ga-trail-two" />
        <div className="ga-grid-trail ga-trail-v1" />
        <div className="ga-grid-trail ga-trail-v2" />
        <span className="ga-grid-node ga-grid-node-1" />
        <span className="ga-grid-node ga-grid-node-2" />
      </div>

      <div className="ga-hero-content ga-container">
        <div className="ga-hero-kicker">
          <span className="ga-pulse" aria-hidden="true" />
          <span>BUILT FOR GYM OWNERS IN INDIA</span>
          <span className="ga-kicker-line" aria-hidden="true" />
          <span>ONE CONNECTED PLATFORM</span>
        </div>

        <h1>
          <span className="ga-line-mask">
            <span className="ga-hero-line-1">Run your gym.</span>
          </span>
          <br />
          <span className="ga-line-mask">
            <span className="ga-hero-line-2 ga-hero-accent">
              From anywhere.
            </span>
          </span>
        </h1>

        <p>
          Less paperwork. More control. Manage members, memberships, payments,
          attendance and follow-ups in one connected workspace.
        </p>

        <div className="ga-actions">
          <MagneticActionLink href="/signup" kind="primary">
            <span>Start free trial</span>
            <ArrowRight size={18} aria-hidden="true" />
          </MagneticActionLink>
          <MagneticActionLink href="#demo" kind="secondary">
            <Play size={18} aria-hidden="true" />
            <span>Explore live demo</span>
          </MagneticActionLink>
        </div>

        <div className="ga-hero-trust">
          <span>
            <Check size={16} aria-hidden="true" /> Assisted migration
          </span>
          <span>
            <Check size={16} aria-hidden="true" /> Mobile-ready
          </span>
          <span>
            <Check size={16} aria-hidden="true" /> Direct human support
          </span>
        </div>
      </div>
    </section>
  );
}

export function LandingDemoSection() {
  return (
    <section id="demo" className="ga-demo-section ga-container">
      <h2 className="sr-only">Interactive product tour</h2>
      <div className="ga-demo-label">
        <span className="ga-eyebrow">
          <i className="ga-pulse" aria-hidden="true" />
          <span>INTERACTIVE PRODUCT TOUR</span>
        </span>
        <small>Try it yourself · fictional gym</small>
      </div>
      <LandingInteractiveDemo />
    </section>
  );
}

export function LandingMigrationSection() {
  return (
    <section id="migration" className="ga-section ga-band">
      <div className="ga-container">
        <SectionHeading
          tag="QUICK MIGRATION"
          title="Switch to GymApra. We'll help you move."
          sub="From paper registers to a digital gym, with a real person guiding you along the way."
        />

        <div className="ga-migration ga-reveal">
          <div className="ga-migration-stage">
            <div className="ga-file-stack" aria-hidden="true">
              <span>
                <BookOpen size={28} />
              </span>
              <span>
                <FileSpreadsheet size={28} />
              </span>
              <span>
                <Camera size={26} />
              </span>
            </div>
            <h3>Your existing records</h3>
            <p>Registers, photos or spreadsheets</p>
          </div>

          <div className="ga-connector" aria-hidden="true">
            <i />
            <em />
            <ArrowRight size={20} />
          </div>

          <div className="ga-migration-stage ga-migration-center">
            <div className="ga-support-visual" aria-hidden="true">
              <Headset size={40} />
              <span>
                <Check size={14} />
              </span>
            </div>
            <h3>We help prepare your data</h3>
            <p>Formatting, review &amp; guided import</p>
          </div>

          <div className="ga-connector" aria-hidden="true">
            <i />
            <em />
            <ArrowRight size={20} />
          </div>

          <div className="ga-migration-stage">
            <div className="ga-import-visual" aria-hidden="true">
              {["Member records", "Membership plans", "Ready to review"].map(
                (label) => (
                  <span key={label}>
                    <Check size={14} />
                    {label}
                  </span>
                )
              )}
            </div>
            <h3>Your digital gym</h3>
            <p>Review, import and get started</p>
          </div>
        </div>

        <div className="ga-migration-support ga-reveal">
          <div className="ga-support-location">
            <MapPin size={26} aria-hidden="true" />
            <div>
              <h3>We&apos;ll visit your gym in Pune, if possible.</h3>
              <p>Selected locations · By appointment and availability</p>
            </div>
          </div>

          <div className="ga-support-remote">
            <Phone size={22} aria-hidden="true" />
            <div>
              <h3>Outside our visit area?</h3>
              <p>We&apos;ll guide you by call or WhatsApp.</p>
            </div>
          </div>

          <ContactDialogTrigger topic="Quick Migration">
            <span>Get migration help</span>
            <ArrowRight size={17} aria-hidden="true" />
          </ContactDialogTrigger>
        </div>

        <p className="ga-note">
          Assisted migration depends on the quality and volume of your existing
          records. Contact us first to arrange protected transfer; do not send
          member records through public messages or the demo.
        </p>
      </div>
    </section>
  );
}

export function LandingWorkflowSection() {
  const steps = [
    { icon: <Users size={22} aria-hidden="true" />, title: "Create plans" },
    {
      icon: <FileSpreadsheet size={22} aria-hidden="true" />,
      title: "Quick Migration",
    },
    { icon: <ScanLine size={22} aria-hidden="true" />, title: "Run your gym" },
    {
      icon: <BarChart3 size={22} aria-hidden="true" />,
      title: "Track & grow",
    },
  ];

  return (
    <section className="ga-workflow ga-container ga-reveal">
      <span className="ga-eyebrow">FROM SETUP TO EVERYDAY OPERATIONS</span>
      <div className="ga-workflow-line">
        {steps.map((step, idx) => (
          <span className="ga-workflow-item" key={step.title}>
            <div>
              <span>{step.icon}</span>
              <b>{step.title}</b>
            </div>
            {idx < steps.length - 1 && (
              <ArrowRight size={18} aria-hidden="true" />
            )}
          </span>
        ))}
      </div>
    </section>
  );
}

export function LandingFeaturesSection() {
  return (
    <section id="features" className="ga-section">
      <div className="ga-container">
        <SectionHeading
          tag="EVERYTHING CONNECTED"
          title="Your entire gym. One clear view."
          sub="The tools you need to manage the floor, the front desk and the business."
        />

        <div className="ga-bento">
          <SpotlightFeatureArticle wide stagger={0}>
            <div className="ga-feature-copy">
              <span className="ga-eyebrow">
                <BarChart3 size={16} aria-hidden="true" />
                DASHBOARD &amp; REPORTS
              </span>
              <h3>Know your numbers.</h3>
              <p>
                See collections, expenses and membership trends in one place.
              </p>
            </div>
            <div className="ga-feature-visual">
              <div className="ga-mini-metrics">
                <div>
                  <small>Collections</small>
                  <b>₹1,86,400</b>
                </div>
                <div>
                  <small>Expenses</small>
                  <b>₹62,800</b>
                </div>
                <div>
                  <small>Members</small>
                  <b>248</b>
                </div>
              </div>
              <LandingChart id="feature" />
              <LandingMiniBars />
            </div>
          </SpotlightFeatureArticle>

          <SpotlightFeatureArticle stagger={1}>
            <div className="ga-feature-copy">
              <span className="ga-eyebrow">
                <Users size={16} aria-hidden="true" />
                MEMBERS &amp; PLANS
              </span>
              <h3>Every member, organized.</h3>
              <p>Profiles, membership validity and renewals.</p>
            </div>
            <div className="ga-mini-list">
              {INITIAL_DEMO_MEMBERS.slice(0, 3).map((m) => (
                <div key={m.id}>
                  <span className="ga-avatar">{getInitials(m.name)}</span>
                  <span>
                    <b>{m.name}</b>
                    <small>{m.plan} plan</small>
                  </span>
                  <DemoStatusPill status={m.status} />
                </div>
              ))}
            </div>
            <DemoJumpLink targetTab="Members">
              <span>Explore members</span>
              <ArrowRight size={15} aria-hidden="true" />
            </DemoJumpLink>
          </SpotlightFeatureArticle>

          <SpotlightFeatureArticle stagger={1}>
            <div className="ga-feature-copy">
              <span className="ga-eyebrow">
                <CreditCard size={16} aria-hidden="true" />
                PAYMENTS
              </span>
              <h3>Keep collections clear.</h3>
              <p>Record payments and track outstanding dues.</p>
            </div>
            <div className="ga-receipt">
              <span className="ga-receipt-check">
                <Check size={22} aria-hidden="true" />
              </span>
              <small>Payment recorded</small>
              <strong>₹1,500</strong>
              <div>
                <span>Monthly membership</span>
                <b>UPI</b>
              </div>
              <div>
                <span>Recorded by</span>
                <b>Owner</b>
              </div>
            </div>
          </SpotlightFeatureArticle>

          <SpotlightFeatureArticle stagger={2}>
            <div className="ga-feature-copy">
              <span className="ga-eyebrow">
                <MessageSquare size={16} aria-hidden="true" />
                FOLLOW-UPS &amp; DUES
              </span>
              <h3>Stay ahead of renewals.</h3>
              <p>Find expiring memberships and prepare manual reminders.</p>
            </div>
            <div className="ga-chat-mini">
              <span>
                Hi Harsh! Your membership expires soon. We&apos;d love to see
                you back.
              </span>
              <small>English · हिंदी · मराठी</small>
              <div>
                <MessageSquare size={14} aria-hidden="true" /> Message preview
              </div>
            </div>
            <DemoJumpLink targetTab="Follow-ups">
              <span>Explore follow-ups</span>
              <ArrowRight size={15} aria-hidden="true" />
            </DemoJumpLink>
          </SpotlightFeatureArticle>

          <SpotlightFeatureArticle stagger={2}>
            <div className="ga-feature-copy">
              <span className="ga-eyebrow">
                <ScanLine size={16} aria-hidden="true" />
                ATTENDANCE
              </span>
              <h3>One search. One tap.</h3>
              <p>Find the member and record today&apos;s attendance.</p>
            </div>
            <div className="ga-check-visual">
              <span className="ga-avatar">SP</span>
              <div>
                <b>Sneha Patil</b>
                <small>Active membership</small>
              </div>
              <span className="ga-receipt-check">
                <Check size={17} aria-hidden="true" />
              </span>
            </div>
            <div className="ga-check-label">
              <Check size={15} aria-hidden="true" /> Sample check-in successful
            </div>
            <DemoJumpLink targetTab="Attendance">
              <span>Try attendance</span>
              <ArrowRight size={15} aria-hidden="true" />
            </DemoJumpLink>
          </SpotlightFeatureArticle>

          <SpotlightFeatureArticle stagger={3}>
            <div className="ga-feature-copy">
              <span className="ga-eyebrow">
                <Wallet size={16} aria-hidden="true" />
                EXPENSES
              </span>
              <h3>See where money goes.</h3>
              <p>Organize rent, utilities and staff costs.</p>
            </div>
            <div className="ga-expense-visual">
              {[
                ["Rent", "₹30,000", 80],
                ["Staff", "₹24,000", 64],
                ["Utilities", "₹8,800", 28],
              ].map(([label, amount, pct]) => (
                <div key={String(label)}>
                  <span>
                    {label}
                    <b>{amount}</b>
                  </span>
                  <div className="ga-meter">
                    <i style={{ width: `${pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </SpotlightFeatureArticle>

          <SpotlightFeatureArticle stagger={3}>
            <div className="ga-feature-copy">
              <span className="ga-eyebrow">
                <Building2 size={16} aria-hidden="true" />
                BRANCHES &amp; STAFF
              </span>
              <h3>Run a connected team.</h3>
              <p>Manage locations and assign staff roles.</p>
            </div>
            <div className="ga-branch-visual">
              {["Main Branch", "Baner Branch"].map((b) => (
                <div key={b}>
                  <Building2 size={16} aria-hidden="true" />
                  <b>{b}</b>
                  <span>Sample</span>
                </div>
              ))}
              <div>
                <ShieldCheck size={16} aria-hidden="true" />
                <b>Staff access</b>
                <span>Role-based</span>
              </div>
            </div>
          </SpotlightFeatureArticle>
        </div>

        <p className="ga-note">
          Product illustrations use fictional data. Available features and plan
          entitlements should be confirmed before purchase.
        </p>
      </div>
    </section>
  );
}

export function LandingMobileShowcaseSection() {
  return (
    <section className="ga-section ga-band">
      <div className="ga-container ga-mobile-showcase ga-reveal">
        <div>
          <span className="ga-eyebrow">YOUR GYM IN YOUR POCKET</span>
          <h2>
            At the front desk.
            <br />
            Or away from it.
          </h2>
          <p>
            Access your gym workspace from a phone, tablet or desktop. Keep
            daily operations moving, wherever you are.
          </p>
          <MagneticActionLink href="/signup" kind="primary">
            <span>Start free trial</span>
            <ArrowRight size={18} aria-hidden="true" />
          </MagneticActionLink>
        </div>

        <div className="ga-device-scene" aria-hidden="true">
          <div className="ga-device-desktop">
            <div className="ga-device-top">
              <i />
              <i />
              <i />
            </div>
            <div className="ga-device-body">
              <div className="ga-device-sidebar">
                <LayoutDashboard size={17} />
                <Users size={17} />
                <MessageSquare size={17} />
                <ScanLine size={17} />
              </div>
              <div>
                <b>Dashboard</b>
                <div className="ga-mini-metrics">
                  <div>
                    <small>Members</small>
                    <b>248</b>
                  </div>
                  <div>
                    <small>Today</small>
                    <b>48</b>
                  </div>
                </div>
                <LandingChart id="device" />
              </div>
            </div>
          </div>

          <div className="ga-device-phone">
            <div className="ga-phone-notch" />
            <b>Attendance</b>
            <small>48 present today</small>
            {INITIAL_DEMO_MEMBERS.slice(0, 3).map((m) => (
              <div key={m.id}>
                <span className="ga-avatar">{getInitials(m.name)}</span>
                <span>
                  {m.name.split(" ")[0]}
                  <small>{m.status}</small>
                </span>
                <Check size={13} />
              </div>
            ))}
            <span className="ga-phone-nav">
              <LayoutDashboard size={14} />
              <Users size={14} />
              <ScanLine size={14} />
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

export function LandingPricingSection() {
  return (
    <section id="pricing" className="ga-section">
      <div className="ga-container">
        <SectionHeading
          tag="SIMPLE MONTHLY PRICING"
          title="A plan for every stage of your gym."
          sub="Start with the essentials. Grow into a connected multi-branch workspace."
        />

        <div className="ga-pricing">
          {PRICING_PLANS.map((plan) => (
            <article
              key={plan.id}
              className={`ga-price ga-reveal ${
                plan.featured ? "ga-price-featured" : ""
              }`}
            >
              <span className="ga-eyebrow">{plan.eyebrow}</span>
              <h3>{plan.name}</h3>
              <p>{plan.desc}</p>
              <div className="ga-price-value">
                {plan.price === null ? "Contact us for pricing" : (<>₹{plan.price.toLocaleString("en-IN")}<small>/month</small></>)}
              </div>
              <MagneticActionLink
                href="/signup"
                kind={plan.featured ? "primary" : "secondary"}
              >
                <span>Start free trial</span>
                <ArrowRight size={17} aria-hidden="true" />
              </MagneticActionLink>
              <div className="ga-price-list">
                {plan.items.map((item) => (
                  <span key={item}>
                    <Check size={16} aria-hidden="true" />
                    {item}
                  </span>
                ))}
              </div>
            </article>
          ))}
        </div>

        <p className="ga-note">
          Proposed monthly plans for review. Final entitlements, trial scope and
          billing terms are confirmed at workspace activation.
        </p>
      </div>
    </section>
  );
}

export function LandingRoadmapSection() {
  return (
    <section id="roadmap" className="ga-section ga-band">
      <div className="ga-container">
        <SectionHeading
          tag="WHAT'S NEXT"
          title="Built to keep growing with you."
          sub="Planned capabilities, not available yet."
        />

        <div className="ga-roadmap">
          {ROADMAP_ITEMS.map((item, idx) => (
            <article
              key={item.id}
              className="ga-road-card ga-reveal"
              data-stagger={((idx % 3) + 1) as 1 | 2 | 3}
            >
              <span className="ga-road-icon">{ROADMAP_ICONS[item.icon]}</span>
              <span className="ga-coming">Coming soon</span>
              <h3>{item.title}</h3>
              <p>{item.desc}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingFaqSection() {
  return (
    <section id="faq" className="ga-section">
      <div className="ga-container ga-faq-layout">
        <SectionHeading
          tag="GOOD TO KNOW"
          title="A few questions before you start."
          sub="Straight answers for gym owners."
        />
        <LandingFaq />
      </div>
    </section>
  );
}

export function LandingServicesSection() {
  return (
    <section id="services" className="ga-section ga-band">
      <div className="ga-container">
        <SectionHeading
          tag="GYMAPRA GROWTH SERVICES"
          title="We help gyms grow beyond software."
          sub="Separate professional services to help your gym attract leads and build its brand."
        />

        <div className="ga-services">
          {GROWTH_SERVICES.map((svc, idx) => (
            <article
              key={svc.id}
              className="ga-service ga-reveal flex flex-col"
              data-stagger={(idx + 1) as 1 | 2 | 3}
            >
              <div className="ga-service-media aspect-video overflow-hidden">
                <Image
                  src={svc.image}
                  alt={svc.alt}
                  width={800}
                  height={450}
                  sizes="(max-width: 650px) 100vw, (max-width: 950px) 50vw, 33vw"
                  loading="lazy"
                  className="ga-service-img h-full w-full object-cover"
                />
              </div>
              <div className="ga-service-copy flex flex-1 flex-col">
                <div className="ga-service-head">
                  <span className="ga-service-icon" aria-hidden="true">
                    {SERVICE_ICONS[svc.icon]}
                  </span>
                  <h3>{svc.title}</h3>
                </div>
                <p>{svc.desc}</p>
                <ContactDialogTrigger
                  topic={svc.title}
                  whatsappMessage={svc.whatsappMessage}
                  kind="secondary"
                  className="ga-service-cta mt-auto"
                >
                  <span>{svc.ctaLabel}</span>
                  <ArrowRight size={16} aria-hidden="true" />
                </ContactDialogTrigger>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingFinalCtaSection() {
  return (
    <section className="ga-section ga-final">
      <div className="ga-final-beam" aria-hidden="true" />
      <div className="ga-container ga-reveal">
        <span className="ga-eyebrow">YOUR NEXT STRONGER MOVE</span>
        <h2>Ready to run your gym smarter?</h2>
        <p>
          Start your digital workspace or talk to our team about switching from
          your existing records.
        </p>
        <div className="ga-actions">
          <MagneticActionLink href="/signup" kind="primary">
            <span>Start free trial</span>
            <ArrowRight size={18} aria-hidden="true" />
          </MagneticActionLink>
          <ContactDialogTrigger topic="GymApra enquiry" kind="secondary">
            <Phone size={18} aria-hidden="true" />
            <span>Talk to us</span>
          </ContactDialogTrigger>
        </div>
      </div>
    </section>
  );
}

export function LandingFooter() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="ga-footer">
      <div className="ga-container">
        <div className="ga-footer-top">
          <div>
            <LandingBrand />
            <p>One connected platform for gym businesses.</p>
          </div>

          <div>
            <b>Product</b>
            <a href="#demo">Live demo</a>
            <a href="#features">Features</a>
            <a href="#pricing">Pricing</a>
          </div>

          <div>
            <b>Support</b>
            <a href="#migration">Quick Migration</a>
            <ContactDialogTrigger topic="Support enquiry" variant="footer">
              Contact GymApra
            </ContactDialogTrigger>
            <a href="#services">Growth Services</a>
          </div>

          <div>
            <b>Company</b>
            <a href="#roadmap">Upcoming releases</a>
            <a href="#faq">FAQ</a>
          </div>
        </div>

        <div className="ga-footer-bottom">
          <span>© {currentYear} GymApra</span>
          <span>Gym management platform</span>
        </div>
      </div>
    </footer>
  );
}
