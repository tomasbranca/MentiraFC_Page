import { Suspense } from "react";
import { Routes, useLocation } from "react-router-dom";

import ErrorBoundary from "../components/errors/ErrorBoundary";
import Loader from "../components/Loader/Loader";
import { appRouteElements } from "./appRouteElements";

const AppRoutes = () => {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary key={pathname}>
      <Suspense fallback={<Loader />}>
        <Routes>{appRouteElements}</Routes>
      </Suspense>
    </ErrorBoundary>
  );
};

export default AppRoutes;
