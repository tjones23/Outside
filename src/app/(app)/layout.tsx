import { AlertNotifier } from "@/components/AlertNotifier";
import { MapHost } from "@/components/map/MapHost";
import { Providers } from "@/components/providers/Providers";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader, TabBar } from "@/components/SiteNav";

/**
 * Everything behind sign-in: the header, the map, the tab bar and the data
 * providers that poll `/api`. The proxy (src/proxy.ts) only lets a request
 * this far with a live session; /login sits outside this group so it loads
 * none of it.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Providers>
      <SiteHeader />
      <MapHost />
      <main className="relative flex-1">{children}</main>
      <SiteFooter />
      <TabBar />
      <AlertNotifier />
    </Providers>
  );
}
