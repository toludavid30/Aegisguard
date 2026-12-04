"use client";

import { useEffect } from "react";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { Hero } from "./Hero";
import { LandingProvider, useLanding } from "./LandingContext";
import { EndpointMatrixModal, QuickStartModal } from "./Modals";
import { NavMenu } from "./NavMenu";
import { PageLoader } from "./PageLoader";
import { FlowsSection, ManifestoBand, MissionSection, ModulesSection, StatsSection } from "./Sections";
import { TerminalPreview } from "./TerminalPreview";

function Page() {
  const { ready } = useLanding();
  useEffect(() => {
    // Always start at the top, as the scroll model in design.md §4.1 expects.
    window.scrollTo(0, 0);
  }, []);
  return (
    <div className={ready ? "landing-ready" : ""}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-[1rem] focus:top-[1rem] focus:z-[130] focus:rounded-pill focus:bg-abyss focus:px-[1rem] focus:py-[0.5rem] focus:text-jade">
        Skip to content
      </a>
      <PageLoader />
      <Header />
      <main id="main">
        <Hero />
        <MissionSection />
        <ManifestoBand />
        <ModulesSection />
        <FlowsSection />
        <StatsSection />
        <TerminalPreview />
      </main>
      <Footer />
      <NavMenu />
      <QuickStartModal />
      <EndpointMatrixModal />
      <noscript>
        <style>{`[data-enter], .line-mask > span, .word { opacity: 1 !important; transform: none !important; } .loader-exit, [data-testid="page-loader"] { display: none; }`}</style>
      </noscript>
    </div>
  );
}

export function LandingPage() {
  return (
    <LandingProvider>
      <Page />
    </LandingProvider>
  );
}
