import { useCallback, useState } from "react";
import { Switch, Route, Router as WouterRouter, Redirect } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import { Capacitor } from "@capacitor/core";
import { AppBootSplash } from "@/components/AppBootSplash";
import { getStoredErpToken, getStoredErpUser } from "@/lib/erpApi";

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

// Native Android APK LEAP-style ERP Pages
import ErpRoleSelect from "@/pages/erp/ErpRoleSelect";
import ErpStudentLogin from "@/pages/erp/ErpStudentLogin";
import ErpDepartmentLogin from "@/pages/erp/ErpDepartmentLogin";
import ErpHome from "@/pages/erp/ErpHome";
import ErpStudents from "@/pages/erp/ErpStudents";
import ErpNotices from "@/pages/erp/ErpNotices";
import ErpAttendance from "@/pages/erp/ErpAttendance";
import ErpStudentAttendance from "@/pages/erp/ErpStudentAttendance";
import ErpFees from "@/pages/erp/ErpFees";
import ErpStudentFees from "@/pages/erp/ErpStudentFees";
import ErpMarks from "@/pages/erp/ErpMarks";
import ErpStudentMarks from "@/pages/erp/ErpStudentMarks";
import ErpTeachers from "@/pages/erp/ErpTeachers";
import WebsiteSettingsHub from "@/pages/erp/website/WebsiteSettingsHub";
import WebsiteAdmissions from "@/pages/erp/website/WebsiteAdmissions";
import WebsiteGalleryMemories from "@/pages/erp/website/WebsiteGalleryMemories";
import WebsiteSeats from "@/pages/erp/website/WebsiteSeats";
import WebsiteMessagesPage from "@/pages/erp/website/WebsiteMessagesPage";
import WebsiteChatSettings from "@/pages/erp/website/WebsiteChatSettings";
import WebsiteAppSettings from "@/pages/erp/website/WebsiteAppSettings";
import { ErpStudentProfilePage } from "@/pages/erp/ErpModulePages";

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

function NativeEntry() {
  const isLoggedIn = Boolean(getStoredErpToken() && getStoredErpUser());
  return isLoggedIn ? <ErpHome /> : <ErpRoleSelect />;
}

function AppRouter() {
  const [bootDone, setBootDone] = useState(!isNative);
  const handleBootComplete = useCallback(() => setBootDone(true), []);

  if (isNative) {
    // Native Android APK Routing Scheme: BootSplash -> LEAP Role Select / Login / Dashboards + Light-Theme Website Settings
    return (
      <>
        {!bootDone && <AppBootSplash onComplete={handleBootComplete} />}
        <Switch>
          <Route path="/" component={NativeEntry} />
          <Route path="/login/student" component={ErpStudentLogin} />
          <Route path="/login/department" component={ErpDepartmentLogin} />
          <Route path="/home" component={ErpHome} />
          <Route path="/students" component={ErpStudents} />
          <Route path="/attendance" component={ErpAttendance} />
          <Route path="/marks" component={ErpMarks} />
          <Route path="/fees" component={ErpFees} />
          <Route path="/notices" component={ErpNotices} />
          <Route path="/teachers" component={ErpTeachers} />
          <Route path="/website-settings" component={WebsiteSettingsHub} />
          <Route path="/website-settings/admissions" component={WebsiteAdmissions} />
          <Route path="/website-settings/gallery" component={WebsiteGalleryMemories} />
          <Route path="/website-settings/seats" component={WebsiteSeats} />
          <Route path="/website-settings/messages" component={WebsiteMessagesPage} />
          <Route path="/website-settings/chat" component={WebsiteChatSettings} />
          <Route path="/website-settings/app" component={WebsiteAppSettings} />
          <Route path="/profile" component={ErpStudentProfilePage} />
          <Route path="/attendance-view" component={ErpStudentAttendance} />
          <Route path="/marks-view" component={ErpStudentMarks} />
          <Route path="/fees-view" component={ErpStudentFees} />

          <Route>
            <Redirect to="/" />
          </Route>
        </Switch>
      </>
    );
  }

  // Web Browser Routing Scheme: Serves original 10 public pages + admin portals on '/admin' subroutes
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