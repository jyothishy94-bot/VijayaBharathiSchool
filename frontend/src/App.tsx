import { Switch, Route, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { Capacitor } from "@capacitor/core";

// Admin Imports
import { AdminLayout } from "@/components/AdminLayout";
import { Dashboard } from "@/pages/Dashboard";
import { SeatController } from "@/pages/SeatController";
import { ChatSettings } from "@/pages/ChatSettings";
import { WebsiteMessages } from "@/pages/WebsiteMessages";
import { AppSettings } from "@/pages/AppSettings";

// Public Site Layout Imports
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { ChatAssistant } from "@/components/ChatAssistant";

// Public Pages Imports
import Home from "@/pages/Home";
import About from "@/pages/About";
import Management from "@/pages/Management";
import Academics from "@/pages/Academics";
import Facilities from "@/pages/Facilities";
import Activities from "@/pages/Activities";
import Gallery from "@/pages/Gallery";
import Admissions from "@/pages/Admissions";
import Transport from "@/pages/Transport";
import Contact from "@/pages/Contact";

const queryClient = new QueryClient();
const isNative = Capacitor.isNativePlatform();

// Layout wrapper for the public school website
function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col font-sans text-foreground bg-background">
      <Navbar />
      <main className="flex-grow">{children}</main>
      <Footer />
      <ChatAssistant />
    </div>
  );
}

function AppRouter() {
  if (isNative) {
    // Native APK Routing Scheme: Direct into Admin Portal (Admissions List + Seat Controller + Chat Settings)
    return (
      <AdminLayout>
        <Switch>
          <Route path="/" component={Dashboard} />
          <Route path="/seats" component={SeatController} />
          <Route path="/messages" component={WebsiteMessages} />
          <Route path="/notices">
            <WebsiteMessages initialTab="notices" />
          </Route>
          <Route path="/chat-settings" component={ChatSettings} />
          <Route path="/settings" component={AppSettings} />
          {/* Fallback to Dashboard for unknown routes on APK */}
          <Route>
            <Redirect to="/" />
          </Route>
        </Switch>
      </AdminLayout>
    );
  }

  // Web Browser Routing Scheme: Serves public pages + admin portals on '/admin' subroutes
  return (
    <Switch>
      {/* Public Pages */}
      <Route path="/">
        <PublicLayout>
          <Home />
        </PublicLayout>
      </Route>
      <Route path="/about">
        <PublicLayout>
          <About />
        </PublicLayout>
      </Route>
      <Route path="/management">
        <PublicLayout>
          <Management />
        </PublicLayout>
      </Route>
      <Route path="/academics">
        <PublicLayout>
          <Academics />
        </PublicLayout>
      </Route>
      <Route path="/facilities">
        <PublicLayout>
          <Facilities />
        </PublicLayout>
      </Route>
      <Route path="/activities">
        <PublicLayout>
          <Activities />
        </PublicLayout>
      </Route>
      <Route path="/gallery">
        <PublicLayout>
          <Gallery />
        </PublicLayout>
      </Route>
      <Route path="/admissions">
        <PublicLayout>
          <Admissions />
        </PublicLayout>
      </Route>
      <Route path="/transport">
        <PublicLayout>
          <Transport />
        </PublicLayout>
      </Route>
      <Route path="/contact">
        <PublicLayout>
          <Contact />
        </PublicLayout>
      </Route>

      {/* Web Admin Portal Subroutes */}
      <Route path="/admin">
        <AdminLayout>
          <Dashboard />
        </AdminLayout>
      </Route>
      <Route path="/admin/seats">
        <AdminLayout>
          <SeatController />
        </AdminLayout>
      </Route>
      <Route path="/admin/messages">
        <AdminLayout>
          <WebsiteMessages />
        </AdminLayout>
      </Route>
      <Route path="/admin/notices">
        <AdminLayout>
          <WebsiteMessages initialTab="notices" />
        </AdminLayout>
      </Route>
      <Route path="/admin/chat-settings">
        <AdminLayout>
          <ChatSettings />
        </AdminLayout>
      </Route>
      <Route path="/admin/settings">
        <AdminLayout>
          <AppSettings />
        </AdminLayout>
      </Route>

      {/* Compatibility Redirects */}
      <Route path="/seats">
        <Redirect to="/admin/seats" />
      </Route>
      <Route path="/messages">
        <Redirect to="/admin/messages" />
      </Route>
      <Route path="/notices">
        <Redirect to="/admin/notices" />
      </Route>
      <Route path="/chat-settings">
        <Redirect to="/admin/chat-settings" />
      </Route>
      <Route path="/settings">
        <Redirect to="/admin/settings" />
      </Route>

      {/* 404 Fallback */}
      <Route>
        <PublicLayout>
          <NotFound />
        </PublicLayout>
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <AppRouter />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;