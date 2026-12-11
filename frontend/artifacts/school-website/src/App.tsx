import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";

// Page imports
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

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/about" component={About} />
      <Route path="/management" component={Management} />
      <Route path="/academics" component={Academics} />
      <Route path="/facilities" component={Facilities} />
      <Route path="/activities" component={Activities} />
      <Route path="/gallery" component={Gallery} />
      <Route path="/admissions" component={Admissions} />
      <Route path="/transport" component={Transport} />
      <Route path="/contact" component={Contact} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <div className="min-h-screen flex flex-col font-sans text-foreground bg-background">
            <Navbar />
            <main className="flex-grow">
              <Router />
            </main>
            <Footer />
          </div>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;