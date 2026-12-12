import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, LogOut, Moon, Plus, Search, Sun, WalletCards } from "lucide-react";
import toast from "react-hot-toast";
import axios from "../utils/axiosInstance.js";
import { clearUser } from "../redux/userSlice.js";
import { toggleTheme } from "../redux/themeSlice.js";
import FinanceInbox from "./FinanceInbox.jsx";
import { links } from "./Sidebar.jsx";

export default function Navbar({ openEntry }) {
  const { currentUser } = useSelector((state) => state.user);
  const { darkMode } = useSelector((state) => state.theme);
  const { pathname, search } = useLocation();
  const [query, setQuery] = useState("");
  const profile = useRef();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const section = links.find((item) => item.to === pathname)?.label;
  useEffect(() => {
    setQuery(pathname === "/transactions" ? new URLSearchParams(search).get("q") || "" : "");
    if (profile.current) profile.current.open = false;
  }, [pathname, search]);

  async function logout() {
    try {
      await axios.post("/auth/logout");
      dispatch(clearUser());
      navigate("/login");
    } catch {
      toast.error("Could not sign out.");
    }
  }
  return <header className="wallet-app-navbar">
    <div className="topbar-location"><WalletCards size={17} /> <span>{section || "My Wallet"}</span></div>
    <form className="topbar-search" role="search" onSubmit={(event) => {
      event.preventDefault();
      const term = query.trim();
      navigate("/transactions" + (term ? "?q=" + encodeURIComponent(term) : ""));
    }}>
      <button type="submit" aria-label="Search transactions"><Search size={17} /></button>
      <input type="search" aria-label="Search transactions" placeholder="Search transactions…" value={query}
        onChange={(event) => setQuery(event.target.value)} />
    </form>
    <div className="topbar-actions">
      <button className="wallet-primary topbar-add" onClick={() => openEntry("expense")}><Plus size={16} /> Quick add</button>
      <FinanceInbox />
      <button className="icon-button" type="button" onClick={() => dispatch(toggleTheme())}
        aria-label={darkMode ? "Switch to light theme" : "Switch to dark theme"}>{darkMode ? <Sun size={18} /> : <Moon size={17} />}</button>
      <details ref={profile} className="profile-menu">
        <summary aria-label="Profile menu">
          {currentUser?.profileImage ? <img src={currentUser.profileImage} alt="" /> :
            <span className="profile-avatar">{currentUser?.name?.[0]?.toUpperCase() || "?"}</span>}
          <ChevronDown size={14} />
        </summary>
        <div className="profile-popover">
          <strong>{currentUser?.name}</strong><small>{currentUser?.email}</small>
          <Link to="/profile" onClick={() => { profile.current.open = false; }}>Profile</Link>
          <Link to="/settings" onClick={() => { profile.current.open = false; }}>Settings</Link>
          <button onClick={logout}><LogOut size={15} /> Sign out</button>
        </div>
      </details>
    </div>
  </header>;
}
