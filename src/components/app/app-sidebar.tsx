import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  Activity,
  BarChart3,
  BookOpen,
  Boxes,
  ChevronRight,
  Filter,
  GitBranch,
  Globe,
  Laptop,
  LayoutDashboard,
  Link2,
  Plug,
  Radio,
  Repeat,
  Settings,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";

const ANALYTICS_SUBMENU = [
  { tab: "overview", label: "Vue d'ensemble", icon: BarChart3 },
  { tab: "funnels", label: "Tunnels", icon: Filter },
  { tab: "ai", label: "IA & Prédictions", icon: Sparkles },
  { tab: "retention", label: "Fidélisation", icon: Repeat },
  { tab: "geo", label: "Géolocalisation", icon: Globe },
] as const;

const btn =
  "h-10 gap-3 rounded-lg px-3 text-[0.925rem] [&>svg]:size-[1.15rem] data-[active=true]:bg-primary/10 data-[active=true]:text-primary data-[active=true]:font-medium";
const subBtn =
  "h-8 gap-2.5 rounded-md px-2.5 text-[0.84rem] [&>svg]:size-3.5 data-[active=true]:bg-primary/10 data-[active=true]:text-primary data-[active=true]:font-medium";

export function AppSidebar() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({ select: (s) => s.location.search as Record<string, unknown> });
  const { setOpenMobile } = useSidebar();
  const close = () => setOpenMobile(false);

  const onAnalytics = path.startsWith("/analytique");
  const activeTab = typeof search?.["tab"] === "string" ? search["tab"] : "overview";
  const [analyticsOpen, setAnalyticsOpen] = useState(onAnalytics);

  useEffect(() => {
    if (onAnalytics) setAnalyticsOpen(true);
  }, [onAnalytics]);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="h-16 justify-center px-4 group-data-[collapsible=icon]:px-2">
        <Logo className="group-data-[collapsible=icon]:[&>span]:hidden" />
      </SidebarHeader>
      <SidebarSeparator className="mx-0" />
      <SidebarContent className="gap-2 px-2 py-4">
        <SidebarGroup className="py-1">
          <SidebarGroupLabel className="mb-1 px-3 text-[0.7rem] font-semibold tracking-wider uppercase">
            Vue d'ensemble
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={path.startsWith("/dashboard")} tooltip="Tableau de bord" className={btn}>
                  <Link to="/dashboard" onClick={close}>
                    <LayoutDashboard />
                    <span>Tableau de bord</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup className="py-1">
          <SidebarGroupLabel className="mb-1 px-3 text-[0.7rem] font-semibold tracking-wider uppercase">
            Analytique
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              <Collapsible open={analyticsOpen} onOpenChange={setAnalyticsOpen} className="group/collapsible">
                <SidebarMenuItem>
                  <CollapsibleTrigger asChild>
                    <SidebarMenuButton isActive={onAnalytics && !analyticsOpen} tooltip="Analytique" className={btn}>
                      <BarChart3 />
                      <span className="flex-1 text-left">Analytique</span>
                      <ChevronRight
                        className={cn(
                          "ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[collapsible=icon]:hidden",
                          analyticsOpen && "rotate-90",
                        )}
                      />
                    </SidebarMenuButton>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <SidebarMenuSub className="mt-1 mr-0 space-y-0.5 pr-0">
                      {ANALYTICS_SUBMENU.map((item) => {
                        const isActive = onAnalytics && activeTab === item.tab;
                        return (
                          <SidebarMenuSubItem key={item.tab}>
                            <SidebarMenuSubButton asChild isActive={isActive} className={subBtn}>
                              <Link
                                to="/analytique"
                                search={item.tab === "overview" ? {} : { tab: item.tab }}
                                onClick={close}
                              >
                                <item.icon />
                                <span>{item.label}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        );
                      })}
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </SidebarMenuItem>
              </Collapsible>

              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={path.startsWith("/cartographie")} tooltip="Cartographie des parcours" className={btn}>
                  <Link to="/cartographie" onClick={close}>
                    <GitBranch />
                    <span>Cartographie</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={path.startsWith("/evolution")} tooltip="Évolution" className={btn}>
                  <Link to="/evolution" onClick={close}>
                    <TrendingUp />
                    <span>Évolution</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={path.startsWith("/evenements")} tooltip="Événements" className={btn}>
                  <Link to="/evenements" onClick={close}>
                    <Activity />
                    <span>Événements</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup className="py-1">
          <SidebarGroupLabel className="mb-1 px-3 text-[0.7rem] font-semibold tracking-wider uppercase">
            Gestion
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={path.startsWith("/saas")} tooltip="SaaS" className={btn}>
                  <Link to="/saas" onClick={close}>
                    <Boxes />
                    <span>SaaS</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={path.startsWith("/affiliation")} tooltip="Affiliation" className={btn}>
                  <Link to="/affiliation" onClick={close}>
                    <Link2 />
                    <span>Affiliation</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={path.startsWith("/integrations")} tooltip="Intégrations" className={btn}>
                  <Link to="/integrations" onClick={close}>
                    <Plug />
                    <span>Intégrations</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup className="py-1">
          <SidebarGroupLabel className="mb-1 px-3 text-[0.7rem] font-semibold tracking-wider uppercase">
            Ressources
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={path.startsWith("/documentation")} tooltip="Documentation" className={btn}>
                  <Link to="/documentation" onClick={close}>
                    <BookOpen />
                    <span>Documentation</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarSeparator className="mx-0" />
      <SidebarFooter className="p-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={path.startsWith("/parametres")} tooltip="Paramètres" className={btn}>
              <Link to="/parametres" onClick={close}>
                <Settings />
                <span>Paramètres</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
