import { SignInButton } from "@clerk/react";
import { AnimatePresence, motion } from "framer-motion";
import { Alert, Button, Input, Select, Skeleton, Typography } from "antd";
import {
	Activity,
	FolderOpen,
	Link2,
	LogIn,
	MousePointerClick,
	RefreshCw,
	Search,
} from "lucide-react";
import { CLERK_ENABLED } from "../clerk";
import { LinkCard } from "./LinkCard";
import type { ShortenedURL } from "../types";

const { Title, Paragraph } = Typography;

export interface DashboardCounts {
	total: number;
	clicks: number;
	active: number;
}

interface DashboardSectionProps {
	isAuthed: boolean;
	authLoading: boolean;
	linksLoaded: boolean;
	linksError: string | null;
	tableLoading: boolean;
	links: ShortenedURL[];
	hasMoreLinks: boolean;
	counts: DashboardCounts;
	searchQuery: string;
	onSearchChange: (value: string) => void;
	filterTag: string | null;
	onFilterTagChange: (tag: string | null) => void;
	availableTags: string[];
	onRefresh: () => void;
	onLoadMore: () => void;
	onCreateLink: () => void;
	getShortUrl: (record: Pick<ShortenedURL, "short_url" | "short_code">) => string;
	onCopy: (text: string) => Promise<boolean>;
	onShare: (shortUrl: string) => void;
	onShowStats: (shortCode: string, shortUrl: string) => void;
	onEdit: (record: ShortenedURL) => void;
	onDelete: (record: ShortenedURL) => void;
	onShowQr: (shortCode: string) => void;
}

const cardVariants = {
	hidden: { opacity: 0, y: 20, scale: 0.97 },
	visible: (i: number) => ({
		opacity: 1,
		y: 0,
		scale: 1,
		transition: { delay: Math.min(i, 5) * 0.04, duration: 0.25 },
	}),
	exit: { opacity: 0, scale: 0.95, transition: { duration: 0.2 } },
};

/** The dashboard: signed-out prompt, KPIs, search/tag toolbar, link grid. */
export function DashboardSection({
	isAuthed,
	authLoading,
	linksLoaded,
	linksError,
	tableLoading,
	links,
	hasMoreLinks,
	counts,
	searchQuery,
	onSearchChange,
	filterTag,
	onFilterTagChange,
	availableTags,
	onRefresh,
	onLoadMore,
	onCreateLink,
	getShortUrl,
	onCopy,
	onShare,
	onShowStats,
	onEdit,
	onDelete,
	onShowQr,
}: DashboardSectionProps) {
	// Signed-out visitors can still shorten links, but the dashboard (search,
	// cards, analytics) needs auth — say so instead of silently hiding it.
	if (CLERK_ENABLED && !isAuthed && !authLoading) {
		return (
			<motion.section
				className="dashboard-section"
				initial={{ opacity: 0, y: 30 }}
				animate={{ opacity: 1, y: 0 }}
				transition={{ delay: 0.3, duration: 0.5 }}
			>
				<div className="empty-state panel-surface">
					<LogIn size={44} />
					<Title level={4}>Manage your links</Title>
					<Paragraph className="dashboard-subtitle">
						You can create a short link without signing in. Authorized users can sign in to edit links and view click analytics.
					</Paragraph>
					<SignInButton mode="modal"><Button type="primary">Sign in to manage links</Button></SignInButton>
				</div>
			</motion.section>
		);
	}

	if (!isAuthed) return null;

	const filtering = Boolean(searchQuery || filterTag);

	return (
		<motion.section
			className="dashboard-section"
			initial={{ opacity: 0, y: 30 }}
			animate={{ opacity: 1, y: 0 }}
			transition={{ delay: 0.3, duration: 0.5 }}
		>
			<div className="dashboard-header">
				<div className="dashboard-header-info">
					<div className="dashboard-title-row">
						<Title level={3} className="dashboard-title">Dashboard</Title>
						{linksLoaded && !linksError ? (
							<span className="dashboard-count">
								{counts.total}{hasMoreLinks ? "+" : ""} {counts.total === 1 ? "link" : "links"}
							</span>
						) : null}
					</div>
					<Paragraph className="dashboard-subtitle">
						Track performance, edit destinations, and explore click analytics.
					</Paragraph>
				</div>
				<Button onClick={onRefresh} loading={tableLoading} icon={<RefreshCw size={16} />}>
					Refresh
				</Button>
			</div>

			{/* Counts describe the loaded page, not the whole account — the labels
			    say so, because a page-scoped number labelled "total" is a lie. */}
			<div className="dash-kpi-strip">
				<div className="dash-kpi panel-surface">
					<span className="dash-kpi-icon"><Link2 size={17} /></span>
					<div>
						<strong>{linksLoaded ? counts.total : "?"}{hasMoreLinks ? "+" : ""}</strong>
						<span>Links loaded</span>
					</div>
				</div>
				<div className="dash-kpi panel-surface">
					<span className="dash-kpi-icon"><MousePointerClick size={17} /></span>
					<div>
						<strong>{linksLoaded ? counts.clicks.toLocaleString() : "?"}</strong>
						<span>Clicks loaded</span>
					</div>
				</div>
				<div className="dash-kpi panel-surface">
					<span className="dash-kpi-icon"><Activity size={17} /></span>
					<div>
						<strong>{linksLoaded ? counts.active.toLocaleString() : "?"}</strong>
						<span>Active now</span>
					</div>
				</div>
			</div>

			<motion.div className="search-toolbar" layout>
				<Input
					prefix={<Search size={16} />}
					placeholder="Search URLs, aliases, or codes"
					aria-label="Search links"
					value={searchQuery}
					onChange={(e) => onSearchChange(e.target.value)}
					allowClear
					className="search-input"
				/>
				<Select
					placeholder={availableTags.length > 0 ? "Filter by tag" : "No tags yet"}
					aria-label="Filter links by tag"
					allowClear
					disabled={availableTags.length === 0 && !filterTag}
					className="tag-filter"
					value={filterTag}
					onChange={(value) => onFilterTagChange(value ?? null)}
					options={availableTags.map((tag) => ({ value: tag, label: tag }))}
				/>
			</motion.div>

			{!linksLoaded ? (
				<div className="links-grid" aria-label="Loading links" role="status">
					{Array.from({ length: 6 }).map((_, i) => (
						<div key={i} className="link-card panel-surface">
							<Skeleton active title={{ width: "55%" }} paragraph={{ rows: 3 }} />
						</div>
					))}
				</div>
			) : linksError ? (
				<Alert type="error" showIcon title="Could not load links" description={linksError}
					action={<Button onClick={onRefresh}>Try again</Button>} />
			) : links.length === 0 ? (
				<div className="empty-state panel-surface">
					<FolderOpen size={44} />
					<Title level={4}>{filtering ? "No matching links" : "No links yet"}</Title>
					<Paragraph>{filtering ? "Try a different search or clear your filters." : "Create a short link to start sharing and tracking clicks."}</Paragraph>
					<Button onClick={() => {
						if (filtering) { onSearchChange(""); onFilterTagChange(null); }
						else onCreateLink();
					}}>{filtering ? "Clear filters" : "Create a link"}</Button>
				</div>
			) : (
				<>
					<div className={`links-grid${tableLoading ? " is-updating" : ""}`}>
						<AnimatePresence mode="popLayout">
							{links.map((link, index) => (
								<motion.div
									key={link.id}
									custom={index}
									variants={cardVariants}
									initial="hidden"
									animate="visible"
									exit="exit"
									layout
								>
									<LinkCard
										record={link}
										getShortUrl={getShortUrl}
										onCopy={onCopy}
										onShare={onShare}
										onShowStats={onShowStats}
										onDelete={onDelete}
										onEdit={onEdit}
										onShowQr={onShowQr}
									/>
								</motion.div>
							))}
						</AnimatePresence>
					</div>
					<div className="links-footer">
						<span className="links-count">
							Showing {links.length} links{tableLoading ? " \u00b7 Updating\u2026" : ""}
						</span>
						{hasMoreLinks ? (
							<Button onClick={onLoadMore} loading={tableLoading}>
								Load more links
							</Button>
						) : null}
					</div>
				</>
			)}
		</motion.section>
	);
}
