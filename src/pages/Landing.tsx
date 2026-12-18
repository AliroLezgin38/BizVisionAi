import { useLocation } from "react-router-dom";
import { Home } from "../site/Home";
import { Features, HowItWorks, Pricing, Questions } from "../site/InfoPages";

/** Public site. One chunk, so moving between its pages never flashes. */
export default function Landing() {
  switch (useLocation().pathname.replace(/\/+$/, "")) {
    case "/imkanlar":
      return <Features />;
    case "/nece-isleyir":
      return <HowItWorks />;
    case "/suallar":
      return <Questions />;
    case "/qiymetler":
      return <Pricing />;
    default:
      return <Home />;
  }
}
