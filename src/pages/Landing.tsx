import { useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Home } from "../site/Home";

/** The public site is one page; the addresses of its former pages open the matching section. */
export default function Landing() {
  // Most visitors go on to this page, so its code is fetched ahead of the click.
  useEffect(() => void import("./Login"), []);
  const section = useLocation().pathname.replace(/^\/+|\/+$/g, "");
  return section ? <Navigate to={`/#${section}`} replace /> : <Home />;
}
