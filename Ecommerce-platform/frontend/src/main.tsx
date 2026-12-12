import { createRoot } from "react-dom/client";
import "@/app/styles/style.css";

// Tự động reload khi gặp lỗi tải chunk cũ sau khi deploy bản build mới
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  window.location.reload();
});

import App from "./app/App";

import { BrowserRouter } from "react-router-dom";

import { Provider as ReduxProvider } from "react-redux";

import { PersistGate } from "redux-persist/integration/react";

import { store, persistor } from "@/app/stores/store";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "@/shared/context/ThemeContext";
import { LanguageProvider } from "@/shared/context/LanguageContext";
import { getEnv } from "@/shared/config/env";

const clientId = getEnv("VITE_GOOGLE_CLIENT_ID", "YOUR_GOOGLE_CLIENT_ID");

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 15 * 60 * 1000,
      refetchOnWindowFocus: false,
      refetchOnMount: false,
      retry: 1,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <ReduxProvider store={store}>
      <PersistGate loading={null} persistor={persistor}>
        <GoogleOAuthProvider clientId={clientId}>
          <QueryClientProvider client={queryClient}>
            <ThemeProvider>
              <LanguageProvider>
                <App />
              </LanguageProvider>
            </ThemeProvider>
          </QueryClientProvider>
        </GoogleOAuthProvider>
      </PersistGate>
    </ReduxProvider>
  </BrowserRouter>,
);
