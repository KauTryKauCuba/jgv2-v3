import type { TeamRole } from "@jobgiga-app/api/shared/team-roles";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { UnsavedChangesGuardBoundary, useUnsavedChangesGuard } from "@/components/form/unsaved-changes-guard";
import { AnimatedRibbon } from "@/components/landing/animated-ribbon";
import {
  BriefcaseIcon,
  BuildingIcon,
  CalendarIcon,
  ChevronDownIcon,
  GiftIcon,
  HomeIcon,
  MegaphoneIcon,
  UserIcon,
  UsersIcon,
  MailIcon,
  UserSearchIcon,
  FileIcon,
  ChartBarIcon,
  ChatIcon,
} from "@/components/landing/icons";
import { Navbar } from "@/components/landing/navbar";
import { useCenterActiveTab } from "@/hooks/use-center-active-tab";
import { showComingSoon } from "@/lib/coming-soon";
import { PhoneVerifyBanner } from "@/components/rewards/phone-verify-banner";
import { RewardPopup } from "@/components/rewards/reward-popup";
import { CompanySwitcher } from "./company-switcher";
import { SampleDataBanner } from "./sample-data-banner";
import { orpc } from "@/utils/orpc";
import { ChatUnreadBadge } from "@/components/chat/unread-badge";
import { NavLinkIcon } from "./nav-link-icon";

export type EmployerNavKey =
  | "overview"
  | "jobs"
  | "applicants"
  | "interviews"
  | "company"
  | "advertisement"
  | "team"
  | "profile"
  | "rewards"
  | "support"
  | "searchTalent"
  | "forms"
  | "analytics"
  | "messages"
  // Pages without a sidebar item of their own (reached from the bell / the Tools menu).
  | "notifications"
  | "refer";

// Remembered per browser, like the redesign.
const SIDEBAR_COLLAPSED_KEY = "jobgiga:employerSidebarCollapsed";
const NAV_PENDING_TIMEOUT_MS = 10_000;

// `ready: false` — the page isn't in v3 yet; the item is there (as in the
// redesign) and says "coming soon" when clicked. TODO(route) for each.
const NAV_ITEMS = [
  { key: "overview", href: "/employer/dashboard", icon: HomeIcon, ready: true },
  { key: "jobs", href: "/employer/jobs", icon: BriefcaseIcon, ready: true },
  { key: "applicants", href: "/employer/applicants", icon: UsersIcon, ready: true },
  // v1's chat.
  { key: "messages", href: "/employer/messages", icon: ChatIcon, ready: true },
  // v1's Search talent.
  { key: "searchTalent", href: "/employer/search-talent", icon: UserSearchIcon, ready: true },
  { key: "interviews", href: "/employer/interviews", icon: CalendarIcon, ready: true },
  { key: "company", href: "/employer/company", icon: BuildingIcon, ready: true },
  { key: "advertisement", href: "/employer/advertisement", icon: MegaphoneIcon, ready: true },
  // v1's Analytics + Scoreboard.
  { key: "analytics", href: "/employer/analytics", icon: ChartBarIcon, ready: true },
  // v1's Forms (the Job Application Form).
  { key: "forms", href: "/employer/forms", icon: FileIcon, ready: true },
  { key: "team", href: "/employer/team", icon: UsersIcon, ready: true },
  { key: "profile", href: "/employer/profile", icon: UserIcon, ready: true },
  // v1's Support page — every team role.
  { key: "support", href: "/employer/support", icon: MailIcon, ready: true },
] as const;
// Only once someone has a campaign reward. Rewards belong to the person, so every team role sees it.
const REWARDS_ITEM = { key: "rewards", href: "/employer/rewards", icon: GiftIcon, ready: true } as const;

// Hiring managers work on their assigned jobs only; Panel members only on
// the interviews they're on (the pages themselves enforce the same).
const LIMITED_NAV: Partial<Record<TeamRole, EmployerNavKey[]>> = {
  hiring_manager: ["overview", "jobs", "applicants", "messages", "searchTalent", "interviews", "analytics", "profile", "support"],
  panel: ["interviews", "profile", "support"],
};

const NAV_ITEM =
  "flex shrink-0 items-center gap-[10px] whitespace-nowrap rounded-full px-[16px] py-[10px] text-sm text-[#4B5468] transition-colors hover:bg-black/[0.03] xl:h-[40px] xl:rounded-[10px]";
const NAV_ITEM_SELECTED =
  "bg-white text-[#141B2E] shadow-[0_1px_2px_rgba(0,0,0,0.06)] xl:bg-brand-teal-soft xl:text-brand-teal-dark xl:shadow-none";

function Sidebar({
  active,
  canManage,
  collapsed,
  onToggleCollapsed,
  hasRewards,
}: {
  active: EmployerNavKey;
  canManage: boolean;
  hasRewards: boolean;
  // Icon-only, xl+ only — below that it's already the compact pill row.
  collapsed: boolean;
  onToggleCollapsed: () => void;
}) {
  const { t } = useTranslation("common");
  const navigate = useNavigate();
  const guardNavigation = useUnsavedChangesGuard();
  const barRef = useCenterActiveTab<HTMLElement>();
  const routerLoading = useRouterState({ select: (s) => s.status === "pending" });
  const [clickedKey, setClickedKey] = useState<EmployerNavKey | null>(null);
  useEffect(() => {
    if (clickedKey === null) return;
    const timer = setTimeout(() => setClickedKey(null), NAV_PENDING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [clickedKey]);

  // The signed-in teammate's role (team.myMembership); until it's loaded,
  // the page's own canManage decides, as before.
  const membershipQuery = useQuery({ ...orpc.team.myMembership.queryOptions(), meta: { suppressErrorToast: true } });
  const teamRole: TeamRole | null = membershipQuery.data?.role ?? (canManage ? null : "panel");
  const allowed = teamRole ? LIMITED_NAV[teamRole] : undefined;
  const baseItems: readonly { key: EmployerNavKey; href: string; icon: typeof HomeIcon; ready: boolean }[] = allowed
    ? NAV_ITEMS.filter((item) => allowed.includes(item.key))
    : NAV_ITEMS;
  const items = hasRewards ? [...baseItems, REWARDS_ITEM] : baseItems;
  const itemClass = (selected: boolean) =>
    `${NAV_ITEM} ${selected ? `${NAV_ITEM_SELECTED} animate-fade-in-up` : ""} ${collapsed ? "xl:justify-center xl:px-0" : ""}`;

  return (
    <aside
      ref={barRef}
      className="scrollbar-hide flex shrink-0 flex-row gap-[4px] overflow-x-auto rounded-full bg-[#F1F4F8] p-[4px] xl:flex-col xl:gap-[2px] xl:rounded-[14px] xl:border xl:border-[#EAEDF2] xl:bg-white xl:p-[10px]"
    >
      {items.map((item) => {
        // A Hiring manager's "Manage Job" is just their own jobs.
        const label = allowed && item.key === "jobs" ? t("dashboard.employerNav.myJobs") : t(`dashboard.employerNav.${item.key}`);
        return (
          <a
            key={item.key}
            href={item.href}
            aria-current={item.key === active ? "page" : undefined}
            title={collapsed ? label : undefined}
            onClick={(e) => {
              e.preventDefault();
              if (item.key === active) return;
              if (!item.ready) {
                showComingSoon();
                return;
              }
              guardNavigation(() => {
                setClickedKey(item.key);
                navigate({ to: item.href });
              });
            }}
            className={itemClass(item.key === active)}
          >
            <NavLinkIcon icon={item.icon} pending={routerLoading && clickedKey === item.key} />
            <span className={collapsed ? "xl:hidden" : ""}>{label}</span>
            {item.key === "messages" && <ChatUnreadBadge side="employer" className={collapsed ? "xl:hidden" : "ml-auto"} />}
          </a>
        );
      })}
      {/* Collapse / expand — xl only, where the vertical layout has width to reclaim. */}
      <button
        type="button"
        onClick={onToggleCollapsed}
        aria-label={collapsed ? t("dashboard.expandSidebar") : t("dashboard.collapseSidebar")}
        title={collapsed ? t("dashboard.expandSidebar") : t("dashboard.collapseSidebar")}
        className="hidden shrink-0 items-center justify-center rounded-[10px] py-[10px] text-[#9AA3B2] transition-colors hover:bg-black/[0.03] hover:text-[#4B5468] xl:flex"
      >
        <ChevronDownIcon className={`h-[11px] w-[11px] transition-transform ${collapsed ? "-rotate-90" : "rotate-90"}`} />
      </button>
    </aside>
  );
}

function readCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * The redesign's EmployerDashboardShell: navbar, the collapsible sidebar,
 * the page's heading and content, and the ribbon — teal, the employer's
 * colour. v3 is a single-page app, so the collapsed state is read before
 * the first paint without the redesign's before-paint script.
 *
 * Under the navbar: the "Get sample data" bar, then the "Verify your phone
 * number" bar (with a campaign's reward, if one runs), and the reward popup;
 * "My Rewards" joins the sidebar once someone has a reward (rewards.hints).
 *
 * Not in v3 yet: the AI assistant bar and its Dashboard / Chat switch.
 */
export function EmployerDashboardShell({
  active,
  canManage = true,
  heading,
  headerAction,
  subheading,
  children,
}: {
  active: EmployerNavKey;
  canManage?: boolean;
  heading: React.ReactNode;
  headerAction?: React.ReactNode;
  subheading: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useTranslation("common");
  // The rail sticks 85px below the top — unless it's taller than the
  // screen, then it scrolls with the page until its bottom is in view.
  const railRef = useRef<HTMLDivElement>(null);
  const [railTop, setRailTop] = useState(85);
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const update = () => setRailTop(Math.min(85, window.innerHeight - rail.offsetHeight - 16));
    const observer = new ResizeObserver(update);
    observer.observe(rail);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(readCollapsed);
  const hintsQuery = useQuery({
    ...orpc.rewards.hints.queryOptions({ input: { audience: "employer" } }),
    meta: { suppressErrorToast: true },
  });
  const hints = hintsQuery.data;
  // Same query the sidebar uses (shared cache): is this company suspended?
  const membership = useQuery({ ...orpc.team.myMembership.queryOptions(), meta: { suppressErrorToast: true } });
  const hasRewards = !!hints?.hasRewards || active === "rewards";
  function toggleSidebarCollapsed() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // Won't persist past a reload, but still applies now.
      }
      return next;
    });
  }

  return (
    <UnsavedChangesGuardBoundary>
      <main className="flex min-h-[100svh] flex-col overflow-x-clip bg-brand-teal-page pb-[92px]">
        <div className="lg:sticky lg:top-0 lg:z-30 lg:bg-brand-teal-page">
          <Navbar pageRole="employer" appShell />
        </div>
        {/* The redesign's "Get sample data" bar: below the navbar, not sticky. */}
        <SampleDataBanner />
        <PhoneVerifyBanner role="employer" show={!!hints?.showVerifyBar} offer={hints?.verifyOffer ?? null} />
        <RewardPopup reward={hints?.popup} />

        <div className="flex flex-1 flex-col">
          <div className="app-shell pt-[20px]">
            <div className="flex flex-col gap-[24px] xl:flex-row xl:items-start">
              {/* `contents` below xl flattens this column so it stacks with the
                  page; xl makes it the sticky rail. */}
              <div
                ref={railRef}
                className={`contents xl:sticky xl:z-20 xl:flex xl:shrink-0 xl:flex-col xl:gap-[10px] ${
                  sidebarCollapsed ? "xl:w-[64px]" : "xl:w-[220px]"
                }`}
                style={{ top: railTop }}
              >
                {/* Only renders once someone actually belongs to more than one
                    company — invisible for the common single-company case. */}
                <CompanySwitcher collapsed={sidebarCollapsed} />
                <Sidebar
                  active={active}
                  canManage={canManage}
                  collapsed={sidebarCollapsed}
                  onToggleCollapsed={toggleSidebarCollapsed}
                  hasRewards={hasRewards}
                />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-[12px]">
                  <h1 className="font-sans text-xl font-semibold text-[#141B2E]" style={{ lineHeight: 1.15, letterSpacing: "-0.02em" }}>
                    {heading}
                  </h1>
                  {headerAction}
                </div>
                <p className="mt-[6px] text-sm leading-[20px] text-[#4B5468]">{subheading}</p>
                {membership.data?.companySuspended && (
                  <p
                    data-db="admin.employer.status"
                    role="status"
                    className="mt-[14px] rounded-[12px] border border-[#F2C4C4] bg-[#FDF1F1] px-[14px] py-[10px] text-sm text-[#C0362C]"
                  >
                    {t("companySuspended.banner")}
                  </p>
                )}

                <div className="mt-[24px]">{children}</div>
              </div>
            </div>
          </div>

          <div className="flex-1" />
          <div className="-mb-[92px] h-[80px] overflow-hidden sm:h-[110px] lg:h-[150px]">
            <AnimatedRibbon />
          </div>
        </div>
      </main>
    </UnsavedChangesGuardBoundary>
  );
}
