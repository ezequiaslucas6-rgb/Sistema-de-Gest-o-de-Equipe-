import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import "./base.css";
import "./global.css";
import { GlobalContextProviders } from "./components/_globalContextProviders";
import { AppShell } from "./components/AppShell";
import { AuthGate } from "./components/AuthGate";
import { AppUpdateGate } from "./components/AppUpdateGate";
import DashboardPage from "./pages/_index";
import ScheduleHubPage from "./pages/escalaHub";
import HolidaysPage from "./pages/feriados";
import TeamsPage from "./pages/equipes";
import LockersPage from "./pages/armarios";
import TvPage from "./pages/tv";
import StockPage from "./pages/estoque";
import AccessPage from "./pages/acessos";
import CashHubPage from "./pages/caixaHub";
import MyAreaPage from "./pages/meu";
import SecurityPage from "./pages/seguranca";
import { useProfile } from "./helpers/profile";
import { registerServiceWorker } from "./helpers/push";

const pages = [
  { path: "/", element: <DashboardPage /> },
  { path: "/escala", element: <ScheduleHubPage /> },
  { path: "/plantao", element: <Navigate to="/escala?aba=regras" replace /> },
  { path: "/motor", element: <Navigate to="/escala?aba=plantao" replace /> },
  { path: "/feriados", element: <HolidaysPage /> },
  { path: "/planejamento", element: <Navigate to="/escala?aba=planejamento" replace /> },
  { path: "/equipes", element: <TeamsPage /> },
  { path: "/ausencias", element: <Navigate to="/escala?aba=ausencias" replace /> },
  { path: "/viagens", element: <Navigate to="/caixa?aba=viagens" replace /> },
  { path: "/armarios", element: <LockersPage /> },
  { path: "/estoque", element: <StockPage /> },
  { path: "/acessos", element: <AccessPage /> },
  { path: "/caixa", element: <CashHubPage /> },
  { path: "/meu", element: <MyAreaPage /> },
  { path: "/seguranca", element: <SecurityPage /> },
];

/** Supervisor vê tudo; supervisor de almoxarifado só a conferência de estoque. */
const AppRoutes = () => {
  const { role } = useProfile();
  if (role === "tecnico") {
    return (
      <Routes>
        <Route path="/meu" element={<AppShell><MyAreaPage /></AppShell>} />
        <Route path="*" element={<Navigate to="/meu" replace />} />
      </Routes>
    );
  }
  if (role === "almoxarifado") {
    return (
      <Routes>
        <Route path="/estoque" element={<AppShell><StockPage /></AppShell>} />
        <Route path="*" element={<Navigate to="/estoque" replace />} />
      </Routes>
    );
  }
  return (
    <Routes>
      {pages.map((p) => (
        <Route key={p.path} path={p.path} element={<AppShell>{p.element}</AppShell>} />
      ))}
      {/* modo TV fica fora do menu lateral, em tela cheia */}
      <Route path="/tv" element={<TvPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

// app instalável no celular (só no site https; o programa do Windows abre do disco)
void registerServiceWorker();

// HashRouter: as rotas ficam depois do "#", o que funciona abrindo o index.html direto do disco (Electron)
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <HashRouter>
      <GlobalContextProviders>
        <AuthGate>
          <AppRoutes />
        </AuthGate>
        {/* app Android: atualização automática (funciona até na tela de login) */}
        <AppUpdateGate />
      </GlobalContextProviders>
    </HashRouter>
  </StrictMode>,
);
