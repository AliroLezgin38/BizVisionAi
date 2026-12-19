import { Link as RouterLink, NavLink as RouterNavLink, type LinkProps, type NavLinkProps } from "react-router-dom";
import { useOrgPath } from "../lib/orgPath";

/** Router links for the panel: `to="/sales"` opens the sales page of the current company. */
export function Link({ to, ...rest }: Omit<LinkProps, "to"> & { to: string }) {
  return <RouterLink to={useOrgPath()(to)} {...rest} />;
}

export function NavLink({ to, ...rest }: Omit<NavLinkProps, "to"> & { to: string }) {
  return <RouterNavLink to={useOrgPath()(to)} {...rest} />;
}
