import { useState, type RefObject } from 'react';
import { GraduationCap, HelpCircle, LogOut, Menu, Search, ShieldCheck, X } from 'lucide-react';

export type AppSection = 'library' | 'doubts' | 'quiz' | 'descriptive' | 'feedback';

interface TopBarProps {
  activeSection: AppSection;
  activeSubjectName: string;
  onNavigate: (section: AppSection) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  userDisplayName?: string | null;
  vaultUnlocked?: boolean;
  onStartTour?: () => void;
  onOpenSecurity?: () => void;
  onSignOut?: () => void;
}

const NAV_ITEMS: Array<{ id: AppSection; label: string }> = [
  { id: 'library', label: 'Library' },
  { id: 'doubts', label: 'Doubts' },
  { id: 'quiz', label: 'Pop Quiz' },
  { id: 'descriptive', label: 'Descriptive' },
  { id: 'feedback', label: 'Feedback' },
];

export function TopBar({
  activeSection,
  activeSubjectName,
  onNavigate,
  searchQuery,
  onSearchQueryChange,
  searchInputRef,
  userDisplayName,
  vaultUnlocked = false,
  onStartTour,
  onOpenSecurity,
  onSignOut,
}: TopBarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNavClick = (section: AppSection) => {
    onNavigate(section);
    setMobileMenuOpen(false);
  };

  const handleSearchChange = (value: string) => {
    if (activeSection !== 'library' && value.trim().length > 0) {
      onNavigate('library');
    }
    onSearchQueryChange(value);
  };

  const searchPlaceholder = `Search in ${activeSubjectName}...`;

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 lg:gap-5">
        {/* Left: Blue Graduation Badge + Title & Subtitle */}
        <button
          type="button"
          onClick={() => handleNavClick('library')}
          className="flex items-center gap-3 text-left shrink-0 group focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#2563EB] rounded-lg cursor-pointer"
        >
          <span className="w-10 h-10 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-xs group-hover:bg-[#1D4ED8] transition-colors">
            <GraduationCap className="w-5 h-5" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] sm:text-base font-bold text-slate-900 leading-tight tracking-tight whitespace-nowrap">
              CA Final Revision Hub
            </span>
            <span className="hidden xl:block text-xs text-slate-500 leading-tight mt-0.5 whitespace-nowrap">
              Slides, infographics, audio, video &amp; modules, organised by chapter
            </span>
          </span>
        </button>

        {/* Center: Clean 5-item navigation */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-1 lg:gap-1.5 text-sm font-medium shrink-0"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-tour={item.id === 'feedback' ? 'nav-feedback' : undefined}
                onClick={() => handleNavClick(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                  isActive
                    ? 'bg-[#EFF6FF] text-[#2563EB] font-semibold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Right: Desktop Search Bar + Compact Sign Out + Mobile Menu Trigger */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex relative items-center w-52 lg:w-64">
            <label htmlFor="archive-global-search" className="sr-only">
              Search in {activeSubjectName}
            </label>
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              id="archive-global-search"
              type="text"
              role="searchbox"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full h-10 pl-9 pr-9 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 transition-all"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                aria-label="Clear search query"
                className="absolute right-2 p-1 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : (
              <span
                aria-hidden="true"
                className="inline-block absolute right-2.5 font-mono text-[11px] text-slate-400 border border-slate-200 rounded px-1.5 py-0.5 bg-white"
              >
                /
              </span>
            )}
          </div>

          {onStartTour && activeSection !== 'feedback' && (
            <button
              type="button"
              onClick={onStartTour}
              title="Take a quick guided tour of this page"
              aria-label="Start page tour"
              className="hidden md:inline-flex items-center gap-1.5 h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:text-[#2563EB] hover:border-blue-200 hover:bg-blue-50/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Tour</span>
            </button>
          )}

          {onOpenSecurity && (
            <button
              type="button"
              onClick={onOpenSecurity}
              title={
                vaultUnlocked
                  ? 'Account & Vault Security (Vault unlocked)'
                  : 'Account & Vault Security (Vault locked)'
              }
              aria-label="Account and vault security"
              className="hidden md:inline-flex items-center gap-1.5 h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:text-[#2563EB] hover:border-blue-200 hover:bg-blue-50/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShieldCheck
                className={`w-3.5 h-3.5 ${vaultUnlocked ? 'text-emerald-600' : 'text-amber-600'}`}
                aria-hidden="true"
              />
              <span className="hidden lg:inline">Security</span>
            </button>
          )}

          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              title={userDisplayName ? `Signed in as ${userDisplayName} — Sign out` : 'Sign out'}
              aria-label="Sign out"
              className="hidden md:inline-flex items-center gap-1.5 h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Sign out</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-[#2563EB] cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Full-width mobile search bar for narrow viewports */}
      <div className="sm:hidden border-t border-slate-100 px-4 py-2.5 bg-white">
        <div className="relative flex items-center w-full">
          <label htmlFor="archive-mobile-search" className="sr-only">
            Search in {activeSubjectName}
          </label>
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="archive-mobile-search"
            type="text"
            role="searchbox"
            value={searchQuery}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full h-9 pl-9 pr-9 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#2563EB]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchQueryChange('')}
              aria-label="Clear mobile search query"
              className="absolute right-2 p-1 text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-slate-200 bg-white px-4 py-3 flex flex-col gap-1"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`text-left px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#EFF6FF] text-[#2563EB] font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          {onStartTour && activeSection !== 'feedback' && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onStartTour();
              }}
              className="mt-2 pt-2.5 border-t border-slate-100 text-left px-3 py-2 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
            >
              <HelpCircle className="w-4 h-4 text-[#2563EB]" aria-hidden="true" />
              <span>Page Tour</span>
            </button>
          )}
          {onOpenSecurity && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenSecurity();
              }}
              className={`${
                onStartTour && activeSection !== 'feedback' ? '' : 'mt-2 pt-2.5 border-t border-slate-100 '
              }text-left px-3 py-2 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer`}
            >
              <ShieldCheck
                className={`w-4 h-4 ${vaultUnlocked ? 'text-emerald-600' : 'text-amber-600'}`}
                aria-hidden="true"
              />
              <span>Account &amp; Vault Security</span>
            </button>
          )}
          {onSignOut && (
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onSignOut();
              }}
              className="text-left px-3 py-2 rounded-lg text-sm font-medium text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Sign out{userDisplayName ? ` (${userDisplayName})` : ''}</span>
            </button>
          )}
        </nav>
      )}
    </header>
  );
}
