import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { AUTH_DISABLED, CLERK_ENABLED, useAppAuth } from "./clerk";
import { LazyMotion, MotionConfig, domAnimation } from "framer-motion";
import { App as AntdApp, Button, Form, Layout } from "antd";
import { useTheme } from "./ThemeProvider";
import { Navbar } from "./components/Navbar";
import { Hero } from "./components/Hero";
import { StatsStrip } from "./components/StatsStrip";
import { SectionGridLines } from "./components/SectionGridLines";
import { DashboardSection } from "./components/DashboardSection";
import { Features } from "./components/Features";
import { SiteFooter } from "./components/SiteFooter";
import { EditModal } from "./components/EditModal";
import { DeleteModal } from "./components/DeleteModal";
import { QrModal } from "./components/QrModal";
import { ShortenerForm } from "./components/ShortenerForm";
import { errorText, linkStatus, normalizeUrl, readJson, resolveExpiry, validateDestination } from "./ui";

const StatsModal = lazy(() => import("./components/StatsModal"));
import type { EditFormValues } from "./components/EditModal";
import type { ShortenFormValues, ShortenedURL } from "./types";

const { Content } = Layout;
// Page size for the dashboard's /api/recent pagination.
const LINKS_PAGE_SIZE = 25;

function App() {
	const [form] = Form.useForm<ShortenFormValues>();
	// Themed message API
	const { message } = AntdApp.useApp();
	const [loading, setLoading] = useState(false);
	const [tableLoading, setTableLoading] = useState(false);
	const [createError, setCreateError] = useState<string | null>(null);
	const [editError, setEditError] = useState<string | null>(null);
	const [linksError, setLinksError] = useState<string | null>(null);
	const linksRequest = useRef<AbortController | null>(null);
	const isFirstMount = useRef(true);
	const [recentLinks, setRecentLinks] = useState<ShortenedURL[]>([]);
	const [result, setResult] = useState<ShortenedURL | null>(null);
	const [showAdvanced, setShowAdvanced] = useState(false);
	const [statsModalVisible, setStatsModalVisible] = useState(false);
	const [currentShortUrl, setCurrentShortUrl] = useState<string>("");
	const [statsCode, setStatsCode] = useState<string | null>(null);
	const [qrModalVisible, setQrModalVisible] = useState(false);
	const [currentQrCode, setCurrentQrCode] = useState<string | null>(null);
	const { isDark, toggleTheme } = useTheme();
	const { isSignedIn, getToken } = useAppAuth();
	// Clerk reports `undefined` until it finishes loading — treat that as
	// "unknown" so the header doesn't flash the signed-out controls.
	const authLoading = CLERK_ENABLED && isSignedIn === undefined;

	const isAuthed = AUTH_DISABLED || (!authLoading && isSignedIn === true);

	// New state for features
	const [editModalVisible, setEditModalVisible] = useState(false);
	const [editLoading, setEditLoading] = useState(false);
	const [editingRecord, setEditingRecord] = useState<ShortenedURL | null>(null);
	const [deleteModalVisible, setDeleteModalVisible] = useState(false);
	const [deleteLoading, setDeleteLoading] = useState(false);
	const [deleteError, setDeleteError] = useState<string | null>(null);
	const [deletingRecord, setDeletingRecord] = useState<ShortenedURL | null>(null);
	const [searchQuery, setSearchQuery] = useState("");
	const [filterTag, setFilterTag] = useState<string | null>(null);
	const [availableTags, setAvailableTags] = useState<string[]>([]);
	// True once the first dashboard fetch settles — keeps the "No links
	// yet" empty state from flashing before results arrive.
	const [linksLoaded, setLinksLoaded] = useState(false);
	// Cursor for /api/recent pagination; hasMore is false once a page comes
	// back short of the page size.
	const [linksOffset, setLinksOffset] = useState(0);
	const [hasMoreLinks, setHasMoreLinks] = useState(false);

	const currentHost = window.location.origin;
	const getShortUrl = useMemo(
		() =>
			(record: Pick<ShortenedURL, "short_url" | "short_code">) =>
				record.short_url || `${currentHost}/${record.short_code}`,
		[currentHost],
	);

	const dashboardStats = useMemo(() => {
		let clicks = 0;
		let active = 0;
		for (const link of recentLinks) {
			clicks += link.click_count;
			if (linkStatus(link) === "Active") active += 1;
		}
		return { total: recentLinks.length, clicks, active };
	}, [recentLinks]);

	/** Auth headers for admin-protected requests: Clerk JWT only.
	 *
	 * Throws when signed in but no session token is available (session still
	 * loading or expired). Creating a link in that state would store it
	 * ownerless — permanently invisible on this dashboard — so failing loudly
	 * here is safer than silently orphaning the link. Callers surface the
	 * message via their normal error UI. */
	const authHeaders = async (): Promise<Record<string, string>> => {
		const headers: Record<string, string> = {};
		if (isSignedIn) {
			const token = await getToken();
			if (token) {
				headers["Authorization"] = `Bearer ${token}`;
			} else {
				throw new Error("Your sign-in session is not ready. Wait a moment and try again.");
			}
		}
		return headers;
	};

	const fetchTags = async (signal?: AbortSignal) => {
		try {
			const response = await fetch("/api/tags", {
				headers: await authHeaders(),
				signal,
			});
			if (response.ok) {
				const data = await response.json();
				if (!signal?.aborted) setAvailableTags(data);
			}
		} catch {
			// Non-critical, silently fail
		}
	};

	const fetchRecentLinks = async (
		search?: string,
		tag?: string | null,
		signal?: AbortSignal,
		offset: number = 0,
	) => {
		if (!isAuthed) return;

		linksRequest.current?.abort();
		const controller = new AbortController();
		linksRequest.current = controller;
		const abort = () => controller.abort();
		signal?.addEventListener("abort", abort, { once: true });
		if (signal?.aborted) controller.abort();
		setTableLoading(true);
		setLinksError(null);
		try {
			const params = new URLSearchParams();
			const searchTerm = search ?? searchQuery;
			const tagFilter = tag === undefined ? filterTag : tag;
			if (searchTerm) params.set("search", searchTerm);
			if (tagFilter) params.set("tag", tagFilter);
			params.set("limit", String(LINKS_PAGE_SIZE));
			params.set("offset", String(offset));

			const url = `/api/recent${params.toString() ? "?" + params.toString() : ""}`;
			const response = await fetch(url, { headers: await authHeaders(), signal: controller.signal });
			const data = await readJson<ShortenedURL[]>(response);
			if (controller.signal.aborted) return;
			setRecentLinks((prev) => (offset > 0 ? [...prev, ...data] : data));
			setLinksOffset(offset + data.length);
			setHasMoreLinks(data.length === LINKS_PAGE_SIZE);
			fetchTags(controller.signal);
		} catch (error) {
			if (!controller.signal.aborted) setLinksError(errorText(error));
		} finally {
			signal?.removeEventListener("abort", abort);
			if (!controller.signal.aborted) {
				setTableLoading(false);
				setLinksLoaded(true);
			}
		}
	};

	const loadMoreLinks = () => fetchRecentLinks(undefined, undefined, undefined, linksOffset);

	const handleCopy = async (text: string) => {
		try {
			if (navigator.clipboard && window.isSecureContext) {
				await navigator.clipboard.writeText(text);
			} else {
				const textarea = document.createElement("textarea");
				textarea.value = text;
				textarea.style.position = "fixed";
				textarea.style.opacity = "0";
				document.body.appendChild(textarea);
				textarea.focus();
				textarea.select();
				const successful = document.execCommand("copy");
				textarea.remove();
				if (!successful) throw new Error("Fallback copy failed");
			}
			message.success("Copied to clipboard.");
			return true;
		} catch {
			message.error("Could not copy the link. Select the short URL and copy it manually.");
			return false;
		}
	};

	const handleShare = async (shortUrl: string) => {
		if (navigator.share) {
			try {
				await navigator.share({ title: "tinylnk", url: shortUrl });
			} catch (error) {
				if (!(error instanceof DOMException && error.name === "AbortError")) {
					message.error("Could not share this link. Try copying it instead.");
				}
			}
		} else {
			await handleCopy(shortUrl);
		}
	};

	const onFinish = async (values: ShortenFormValues) => {
		setLoading(true);
		setCreateError(null);

		try {
			const hours = resolveExpiry(values);
			const response = await fetch("/api/shorten", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					// Sending the token (when signed in) makes the link *owned* by
					// this user, so only they can manage it on the dashboard.
					...(await authHeaders()),
				},
				body: JSON.stringify({
					url: normalizeUrl(values.url),
					custom_alias: values.custom_alias?.trim() || null,
					expires_in_hours: hours,
					max_clicks: values.max_clicks ? Number(values.max_clicks) : null,
					tag: values.tag?.trim() || null,
				}),
			});

			const data = await readJson<ShortenedURL>(response);
			setResult(data);
			form.resetFields();
			setShowAdvanced(false);
			message.success("Your short link is ready.");
			if (isAuthed) {
				await fetchRecentLinks();
			}
		} catch (error: unknown) {
			const errorMessage =
				error instanceof Error
					? error.message
					: "Could not create the link. Please try again.";
			setCreateError(errorMessage);
		} finally {
			setLoading(false);
		}
	};

	// The modal is self-contained (keyed per link): it fetches its own data and
	// owns the date-range state, so opening it only records which link is shown.
	const showStats = (shortCode: string, shortUrl: string) => {
		if (!isAuthed) return;
		setCurrentShortUrl(shortUrl);
		setStatsCode(shortCode);
		setStatsModalVisible(true);
	};

	const handleDelete = (record: ShortenedURL) => {
		if (!isAuthed) {
			message.warning("Please sign in to delete links.");
			return;
		}
		setDeletingRecord(record);
		setDeleteError(null);
		setDeleteModalVisible(true);
	};

	const confirmDelete = async () => {
		if (!deletingRecord || !isAuthed) return;
		setDeleteLoading(true);
		setDeleteError(null);

		try {
			const code = deletingRecord.short_code;
			const response = await fetch(`/api/urls/${encodeURIComponent(code)}`, {
				method: "DELETE",
				headers: await authHeaders(),
			});

			if (!response.ok) {
				const data = await response.json().catch(() => null);
				setDeleteError(data?.detail || "Could not delete the link. Please try again.");
				return;
			}

			message.success("Link deleted.");
			const deletedId = deletingRecord.id;
			setRecentLinks((prev) => prev.filter((l) => l.id !== deletedId));
			// The offset counts rows already fetched from the server; a deleted
			// row is gone from that list, so leaving the offset alone would ask
			// for the next page one row too far and silently skip a link.
			setLinksOffset((offset) => Math.max(0, offset - 1));
			setResult((prev) => (prev?.id === deletedId ? null : prev));
			setDeleteModalVisible(false);
			setDeletingRecord(null);
		} catch (error) {
			console.error("Failed to delete", error);
			setDeleteError("Could not delete the link. Check your connection and try again.");
		} finally {
			setDeleteLoading(false);
		}
	};

	const handleEdit = (record: ShortenedURL) => {
		if (!isAuthed) return;
		setEditingRecord(record);
		setEditError(null);
		setEditModalVisible(true);
	};

	const handleEditSave = async (shortCode: string, data: EditFormValues) => {
		if (!isAuthed) return;
		setEditLoading(true);
		setEditError(null);

		try {
			const response = await fetch(`/api/urls/${shortCode}`, {
				method: "PUT",
				headers: {
					"Content-Type": "application/json",
					...await authHeaders(),
				},
				body: JSON.stringify({
					original_url: normalizeUrl(data.original_url),
					// "" clears the alias; the field is prefilled with the current
					// alias, so a tag-only edit sends it back unchanged.
					custom_alias: (data.custom_alias ?? "").trim(),
					tag: (data.tag ?? "").trim(),
					// null = leave unchanged; 0 on expiry/limit = clear it (backend).
					expires_in_hours: data.expires_in_hours ?? null,
					max_clicks: data.max_clicks ?? 0,
				}),
			});

			const updated = await readJson<ShortenedURL>(response);
			setResult((previous) => previous?.id === updated.id ? updated : previous);
			message.success("Link updated.");
			setEditModalVisible(false);
			setEditingRecord(null);
			await fetchRecentLinks();
		} catch (error) {
			console.error("Failed to update", error);
			setEditError(errorText(error));
		} finally {
			setEditLoading(false);
		}
	};

	useEffect(() => {
		if (!isAuthed) {
			linksRequest.current?.abort();
			setStatsModalVisible(false);
			setEditModalVisible(false);
			setDeleteModalVisible(false);
			setDeletingRecord(null);
			setLinksError(null);
			setTableLoading(false);
			setRecentLinks([]);
			setAvailableTags([]);
			setLinksLoaded(false);
			isFirstMount.current = true;
			return;
		}

		linksRequest.current?.abort();
		setTableLoading(true);
		const controller = new AbortController();
		// Instant fetch on mount or tag click; debounce only while actively typing a search query
		const delay = isFirstMount.current || !searchQuery ? 0 : 300;
		isFirstMount.current = false;

		const timer = setTimeout(() => {
			fetchRecentLinks(searchQuery, filterTag, controller.signal);
		}, delay);

		return () => {
			clearTimeout(timer);
			controller.abort();
			linksRequest.current?.abort();
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [isAuthed, searchQuery, filterTag]);

	// Ctrl+K / Cmd+K focuses the URL input (Escape closes AntD modals natively).
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
				const target = e.target as HTMLElement | null;
				if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
				e.preventDefault();
				document.getElementById("tinylnk-url-input")?.focus();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	const focusShortener = () => document.getElementById("tinylnk-url-input")?.focus();

	return (
		<MotionConfig reducedMotion="user">
			<LazyMotion features={domAnimation}>
				<Layout className={`app-layout ${isDark ? "dark" : "light"}`}>
					{/* ─── Header (Watermelon UI Landing-01 Matching) ─── */}
					<Navbar
						isDark={isDark}
						onToggleTheme={toggleTheme}
						isSignedIn={isSignedIn}
						authLoading={authLoading}
					/>

					<Content className="app-content" id="main-content">
						<div className="content-wrapper">
							{/* ─── Hero ──────────────────────────────────────────────── */}
							<Hero />

							{/* ─── Specifications Strip ───────────────────────────────── */}
							<StatsStrip />

							<ShortenerForm
								form={form}
								loading={loading}
								showAdvanced={showAdvanced}
								onToggleAdvanced={() => setShowAdvanced((v) => !v)}
								onSubmit={onFinish}
								validateUrlInput={validateDestination}
								error={createError}
								onDismissError={() => setCreateError(null)}
								result={result}
								onCopy={handleCopy}
								onShowQr={(shortCode) => {
									setCurrentQrCode(shortCode);
									setQrModalVisible(true);
								}}
								getShortUrl={getShortUrl}
							/>

							<div id="dashboard" className="dashboard-anchor">
								<SectionGridLines top={false} bottom={true} highlightCorner="none" />
								<div className="section-container">
									<DashboardSection
										isAuthed={isAuthed}
										authLoading={authLoading}
										linksLoaded={linksLoaded}
										linksError={linksError}
										tableLoading={tableLoading}
										links={recentLinks}
										hasMoreLinks={hasMoreLinks}
										counts={dashboardStats}
										searchQuery={searchQuery}
										onSearchChange={setSearchQuery}
										filterTag={filterTag}
										onFilterTagChange={setFilterTag}
										availableTags={availableTags}
										onRefresh={() => fetchRecentLinks()}
										onLoadMore={loadMoreLinks}
										onCreateLink={focusShortener}
										getShortUrl={getShortUrl}
										onCopy={handleCopy}
										onShare={handleShare}
										onShowStats={showStats}
										onEdit={handleEdit}
										onDelete={handleDelete}
										onShowQr={(shortCode) => {
											setCurrentQrCode(shortCode);
											setQrModalVisible(true);
										}}
									/>
								</div>
							</div>

							<Features />
							<SiteFooter />

							{/* ─── Modals ─────────────────────────────────────────────── */}
							{statsModalVisible && statsCode && (
								<Suspense fallback={<div role="status" className="modal-loading-notice">Loading analytics… <Button onClick={() => setStatsModalVisible(false)}>Cancel</Button></div>}>
									<StatsModal key={statsCode} shortCode={statsCode} currentShortUrl={currentShortUrl}
										onClose={() => setStatsModalVisible(false)} getAuthHeaders={authHeaders} />
								</Suspense>
							)}
							<EditModal
								open={editModalVisible}
								record={editingRecord}
								loading={editLoading}
								error={editError}
								onClose={() => {
									if (editLoading) return;
									setEditModalVisible(false);
									setEditingRecord(null);
								}}
								onSave={handleEditSave}
							/>

							<DeleteModal
								open={deleteModalVisible}
								record={deletingRecord}
								loading={deleteLoading}
								error={deleteError}
								onConfirm={confirmDelete}
								onClose={() => {
									if (deleteLoading) return;
									setDeleteModalVisible(false);
									setDeletingRecord(null);
								}}
							/>

							<QrModal
								open={qrModalVisible}
								shortCode={currentQrCode}
								onClose={() => {
									setQrModalVisible(false);
									setCurrentQrCode(null);
								}}
							/>
						</div>
					</Content>
				</Layout>
			</LazyMotion>
		</MotionConfig>
	);
}

export default App;
