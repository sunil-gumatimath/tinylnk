import { Logo } from "./Logo";
import { SectionGridLines } from "./SectionGridLines";

/** Static site footer. */
export function SiteFooter() {
	return (
		<footer className="site-footer">
			<SectionGridLines top={false} bottom={false} highlightCorner="none" />
			<div className="section-container">
				<div className="footer-frame">
					<span className="crosshair ch-tl" aria-hidden="true" />
					<span className="crosshair ch-tr" aria-hidden="true" />
					<span className="crosshair ch-bl" aria-hidden="true" />
					<span className="crosshair ch-br" aria-hidden="true" />

					<div className="footer-top">
						<div className="footer-brand-col">
							<a href="#top" className="footer-brand" aria-label="tinylnk home">
								<Logo size="md" />
							</a>
							<p className="footer-desc">
								Modern, fast, self-hosted link management with real-time analytics and QR code generation.
							</p>
						</div>

						<div className="footer-links-grid">
							<div className="footer-col">
								<span className="footer-col-title">NAVIGATION</span>
								<a href="#shorten-form">Create short link</a>
								<a href="#dashboard">Dashboard</a>
								<a href="#features">Capabilities</a>
							</div>
							<div className="footer-col">
								<span className="footer-col-title">TECH STACK</span>
								<span className="footer-spec-item">FastAPI backend</span>
								<span className="footer-spec-item">Neon PostgreSQL</span>
								<span className="footer-spec-item">React 19 + Vite</span>
							</div>
							<div className="footer-col">
								<span className="footer-col-title">PROJECT</span>
								<a href="https://github.com/sunil-gumatimath/tinylnk" target="_blank" rel="noopener noreferrer">
									GitHub Repository ↗
								</a>
								<a href="https://github.com/sunil-gumatimath/tinylnk/issues" target="_blank" rel="noopener noreferrer">
									Report an Issue ↗
								</a>
							</div>
						</div>
					</div>

					<div className="footer-bottom">
						<span className="footer-note">SELF-HOSTED LINK SHORTENER // OPEN SOURCE</span>
						<span className="footer-mono-tag">v1.0.0</span>
					</div>
				</div>
			</div>
		</footer>
	);
}
