import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { RecordStoreProvider } from "./contexts/RecordStoreContext";
import { SearchPalette } from "./components/SearchPalette";
import { FloatingQuickAdd } from "./components/FloatingQuickAdd";
import { AppLock } from "./components/AppLock";
import { TimersProvider } from "./contexts/TimersContext";
import { TimerBar } from "./components/TimerBar";
import { NativeBridges } from "./components/NativeBridges";
import { FileSyncBridge } from "./components/FileSyncBridge";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";
import { Login } from "./pages/Login";
import { useAuth } from "./_core/hooks/useAuth";
import { ScopeSyncGate } from "./components/ScopeSyncGate";
import type { ReactNode } from "react";

/**
 * Nothing of the journal is mounted until someone is signed in. Everything is
 * keyed by the account, so switching accounts starts from a clean slate. A
 * device that has signed in before still opens offline.
 */
function AuthGate({ children }: { children: ReactNode }) {
  const auth = useAuth();

  if (auth.loading) return null;
  if (!auth.user) return <Login />;
  const owner = String(auth.user.id);
  return (
    <ScopeSyncGate key={owner} owner={owner}>
      {children}
    </ScopeSyncGate>
  );
}

function Router() {
  // make sure to consider if you need authentication for certain routes
  return (
    <Switch>
      <Route path={"/"} component={Home} />
      <Route path={"/404"} component={NotFound} />
      {/* Final fallback route */}
      <Route component={NotFound} />
    </Switch>
  );
}

// NOTE: About Theme
// - First choose a default theme according to your design style (dark or light bg), than change color palette in index.css
//   to keep consistent foreground/background color across components
// - If you want to make theme switchable, pass `switchable` ThemeProvider and use `useTheme` hook

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider
        defaultTheme="dark"
        // switchable
      >
        <Toaster />
        <AuthGate>
          <RecordStoreProvider>
            <TimersProvider>
              <TooltipProvider>
                {/* App-wide, so Cmd+K reaches the journal from any page. */}
                <SearchPalette />
                {/* Search and quick-add buttons, on every page. */}
                <FloatingQuickAdd />
                {/* Optional PIN screen and the hide-now cover. */}
                <AppLock />
                {/* Above the router, so a rest timer survives navigating away
                    from the page that started it. */}
                <TimerBar />
                {/* Reminder schedule and home-screen widget, kept in step with
                    the journal. Renders nothing. */}
                <NativeBridges />
                {/* Backs attached files and photos up to the account. */}
                <FileSyncBridge />
                <Router />
              </TooltipProvider>
            </TimersProvider>
          </RecordStoreProvider>
        </AuthGate>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
