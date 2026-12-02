import { Activity, Link2, ScanQrCode } from "lucide-react";
import { CornerTicks } from "./CornerTicks";
import { SectionGridLines } from "./SectionGridLines";

/** Static "Capabilities" section under the dashboard. */
export function Features() {
	return (
		<section className="features-section" id="features" aria-labelledby="features-title">
			<SectionGridLines top={false} bottom={true} highlightCorner="none" />
			<div className="section-container">
				<header className="features-heading">
					<span className="section-kicker"><span aria-hidden="true">//</span> CAPABILITIES</span>
					<h2 id="features-title">More than shorter links</h2>
					<p>Choose a memorable address, share it as a QR code, and see how people use it.</p>
				</header>
				<div className="features-grid">
					<article className="feature-card feature-card--alias has-corner-ticks">
						<CornerTicks />
						<span className="feature-icon"><Link2 size={18} /></span>
						<div>
							<span className="feature-label">CUSTOM ALIASES</span>
							<h3>Choose your own link name</h3>
							<p>Replace a random code with a name that’s easy to recognize and share.</p>
						</div>
					</article>
					<article className="feature-card has-corner-ticks">
						<CornerTicks />
						<span className="feature-icon"><ScanQrCode size={18} /></span>
						<div>
							<span className="feature-label">QR SHARING</span>
							<h3>Share links in print</h3>
							<p>Download a QR code for any short link and choose its colors.</p>
						</div>
					</article>
					<article className="feature-card feature-card--analytics has-corner-ticks">
						<CornerTicks />
						<span className="feature-icon"><Activity size={18} /></span>
						<div>
							<span className="feature-label">CLICK ANALYTICS</span>
							<h3>Understand your traffic</h3>
							<p>Review click trends, browsers, operating systems, referring sites, and individual visits.</p>
						</div>
					</article>
				</div>
			</div>
		</section>
	);
}
