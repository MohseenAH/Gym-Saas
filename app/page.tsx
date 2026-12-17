import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCachedUser } from "@/lib/supabase/server";
import { resolvePostLoginRedirect } from "@/lib/auth/redirect";
import { COMPANY_CONTACT } from "@/lib/config/company";
import { PRODUCTION_APP_URL } from "@/lib/auth/invitations";
import { LandingChrome } from "@/components/landing/landing-chrome";
import { LandingNavbar } from "@/components/landing/landing-navbar";
import {
  LandingDemoSection,
  LandingFaqSection,
  LandingFeaturesSection,
  LandingFinalCtaSection,
  LandingFooter,
  LandingHeroSection,
  LandingMigrationSection,
  LandingMobileShowcaseSection,
  LandingPricingSection,
  LandingRoadmapSection,
  LandingServicesSection,
  LandingWorkflowSection,
} from "@/components/landing/landing-sections";

export const metadata: Metadata = {
  title: "GymApra — Run Your Gym. From Anywhere.",
  description:
    "Manage gym members, membership plans, daily attendance, manual payments, and renewal follow-ups in one connected workspace built for desktop and mobile browsers.",
  alternates: {
    canonical: PRODUCTION_APP_URL,
  },
  openGraph: {
    title: "GymApra — Run Your Gym. From Anywhere.",
    description:
      "Manage members, memberships, collections, attendance, and follow-ups in one connected workspace.",
    url: PRODUCTION_APP_URL,
    siteName: "GymApra",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "GymApra — Run Your Gym. From Anywhere.",
    description:
      "Manage members, memberships, collections, attendance, and follow-ups in one connected workspace.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default async function HomePage() {
  const user = await getCachedUser();

  if (user) {
    const destination = await resolvePostLoginRedirect();
    redirect(destination.path);
  }

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        name: COMPANY_CONTACT.name,
        url: PRODUCTION_APP_URL,
        email: COMPANY_CONTACT.email,
      },
      {
        "@type": "WebSite",
        name: "GymApra",
        url: PRODUCTION_APP_URL,
      },
      {
        "@type": "SoftwareApplication",
        name: "GymApra",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        url: PRODUCTION_APP_URL,
        description:
          "Responsive web platform for managing gym members, plans, manual payments, attendance, and follow-ups.",
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <LandingChrome>
        <LandingNavbar />
        <main id="main">
          <LandingHeroSection />
          <LandingDemoSection />
          <LandingMigrationSection />
          <LandingWorkflowSection />
          <LandingFeaturesSection />
          <LandingMobileShowcaseSection />
          <LandingPricingSection />
          <LandingRoadmapSection />
          <LandingFaqSection />
          <LandingServicesSection />
          <LandingFinalCtaSection />
        </main>
        <LandingFooter />
      </LandingChrome>
    </>
  );
}
