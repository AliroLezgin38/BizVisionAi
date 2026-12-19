import { Link } from "react-router-dom";
import { WaveVideo } from "../components/WaveVideo";
import { delay, REGISTER } from "./shared";
import { Closing, Footer } from "./Closing";
import { Assistant, HowItWorks, Pricing, Questions, Safety } from "./Sections";
import { Showcase } from "./Showcase";
import { SiteShell } from "./SiteShell";
import { TaxCalculator } from "./TaxCalculator";

export function Home() {
  return (
    <SiteShell title="BizVision AI: vergi, qaimə, satış və anbar bir yerdə" background={<WaveVideo className="hero-photo" />}>
      <main>
        <div className="first">
          <div className="hero">
            <div className="hero-copy">
              <div className="badge appear appear--pop" style={delay("0.22s")}>
                <svg className="badge-star" viewBox="0 0 24 24" width="18" height="20" fill="currentColor" aria-hidden="true">
                  <path d="M12 2.6C12.55 2.6 12.88 3.15 13.08 4.7c.62 4.7 1.52 5.6 6.22 6.22 1.55.2 2.1.53 2.1 1.08s-.55.88-2.1 1.08c-4.7.62-5.6 1.52-6.22 6.22-.2 1.55-.53 2.1-1.08 2.1s-.88-.55-1.08-2.1c-.62-4.7-1.52-5.6-6.22-6.22C3.15 12.88 2.6 12.55 2.6 12s.55-.88 2.1-1.08c4.7-.62 5.6-1.52 6.22-6.22C11.12 3.15 11.45 2.6 12 2.6Z" />
                </svg>
                KOB-lar üçün maliyyə və satış platforması
              </div>
              <h1>
                <span className="headline-line">
                  <span className="appear appear--mask" style={delay("0.42s")}>Biznesinizi <em>süni intellekt</em> ilə</span>
                </span>{" "}
                <span className="headline-line">
                  <span className="appear appear--mask" style={delay("0.62s")}>bir kabinetdən idarə edin.</span>
                </span>
              </h1>
              <p className="lede appear appear--soft" style={delay("0.82s")}>
                Satış faylını yükləyin. Vergini və son tarixləri sistem hesablasın, suallarınıza AI köməkçi cavab versin.
              </p>
              <div className="hero-actions">
                <Link to={REGISTER} className="btn btn-solid appear appear--btn" style={delay("0.96s")}>Pulsuz başlayın</Link>
                <Link to="/#imkanlar" className="btn btn-ghost appear appear--side" style={delay("1.10s")}>Kabinetə baxın</Link>
              </div>
            </div>
          </div>
          <div className="stats">
            <div className="stat appear appear--stat" style={delay("1.12s")}>
              <svg className="stat-icon" viewBox="0 0 24 24" aria-hidden="true">
                <defs>
                  <linearGradient id="pill-a" x1="3" y1="2" x2="14" y2="22" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#fff" stopOpacity=".38" />
                    <stop offset="1" stopColor="#3a3a3a" stopOpacity=".62" />
                  </linearGradient>
                  <linearGradient id="pill-b" x1="13" y1="2" x2="24" y2="22" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#3a3a3a" stopOpacity=".38" />
                    <stop offset="1" stopColor="#fff" stopOpacity=".62" />
                  </linearGradient>
                </defs>
                <rect x="3.4" y="2.6" width="7.2" height="18.8" rx="3.6" fill="url(#pill-a)" />
                <rect x="13.4" y="2.6" width="7.2" height="18.8" rx="3.6" fill="url(#pill-b)" />
                <rect x="9.2" y="10.9" width="5.6" height="2.2" rx="1.1" fill="#4a4a4a" />
              </svg>
              4 vergi rejimi üzrə hesablama
            </div>
            <div className="stat appear appear--stat" style={delay("1.28s")}>
              <svg className="stat-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="2.4" y="2.4" width="19.2" height="19.2" rx="6.2" fill="#fff" />
                <path d="M12 7.1v7.4M8.15 12.35L12 16.2l3.85-3.85" stroke="#111" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Excel və CSV fayllarından idxal
            </div>
            <div className="stat appear appear--stat" style={delay("1.44s")}>
              <svg className="stat-icon stat-icon-wide" viewBox="0 0 40 22" aria-hidden="true">
                <circle cx="10.2" cy="11" r="9.2" fill="#2b2b2b" />
                <path d="M6.5 10.2l.7-3.6 2.5 2.1zM13.9 10.2l-.7-3.6-2.5 2.1z" fill="#f4f4f4" />
                <ellipse cx="10.2" cy="12.1" rx="4.15" ry="3.7" fill="#f4f4f4" />
                <circle cx="8.7" cy="11.8" r=".7" fill="#1a1a1a" />
                <circle cx="11.7" cy="11.8" r=".7" fill="#1a1a1a" />
                <circle cx="20.2" cy="11" r="9.2" fill="#fff" />
                <circle cx="17" cy="9.4" r="1.7" fill="#111" />
                <circle cx="23.4" cy="9.4" r="1.7" fill="#111" />
                <ellipse cx="20.2" cy="12" rx="1.1" ry=".8" fill="#111" />
                <path d="M17.4 14.2c1.6 1.8 4 1.8 5.6 0" fill="none" stroke="#111" strokeWidth="1.2" strokeLinecap="round" />
                <circle cx="30.2" cy="11" r="9.2" fill="#4361ee" />
                <text x="30.2" y="15.4" fontSize="12.5" fontWeight="700" textAnchor="middle" fill="#fff">B</text>
              </svg>
              Sahib, mühasib və izləyici rolları
            </div>
          </div>
        </div>
        <Showcase />
        <HowItWorks />
        <TaxCalculator />
        <Assistant />
        <Safety />
        <Pricing />
        <Questions />
        <Closing />
      </main>
      <Footer />
    </SiteShell>
  );
}
