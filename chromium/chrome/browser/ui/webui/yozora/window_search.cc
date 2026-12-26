// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/webui/yozora/window_controller.h"

#include <algorithm>
#include <set>
#include <utility>
#include "base/functional/bind.h"
#include "base/functional/callback_helpers.h"
#include "base/i18n/case_conversion.h"
#include "base/strings/string_number_conversions.h"
#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/app/chrome_command_ids.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_commands.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/incognito_allowed_url.h"
#include "chrome/browser/ui/singleton_tabs.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "chrome/browser/ui/yozora/address.h"
#include "chrome/browser/ui/yozora/wording.h"
#include "chrome/common/pref_names.h"
#include "components/prefs/pref_service.h"
#include "content/public/browser/web_contents.h"

namespace yozora {
namespace {
using base::NumberToString;
constexpr int kCapture = -1;
constexpr int kAddPage = -2;
constexpr int kMakeDefault = -3;
struct CommandRow {
  int command;
  std::string_view english;
  std::string_view key;

  std::string title() const { return Say(english); }
};
constexpr CommandRow kCommands[] = {
    {IDC_CLOSE_TAB, "Close Tab", "⌘W"},
    {IDC_RESTORE_TAB, "Reopen Closed Tab", "⇧⌘T"},
    {IDC_DUPLICATE_TAB, "Duplicate Tab", ""},
    {IDC_YOZORA_TOGGLE_PIN, "Pin or Unpin Tab", "⌘D"},
    {IDC_YOZORA_TOGGLE_FAVORITE, "Add to or Remove from Favorites", ""},
    {IDC_YOZORA_CLEAR_TABS, "Clear Unpinned Tabs", "⇧⌘K"},
    {IDC_YOZORA_NEW_FOLDER, "New Folder", ""},
    {IDC_YOZORA_TOGGLE_MUTE, "Mute Tab", ""},
    {IDC_SELECT_NEXT_TAB, "Next Tab", "⌃⇥"},
    {IDC_SELECT_PREVIOUS_TAB, "Previous Tab", "⌃⇧⇥"},
    {IDC_RELOAD, "Reload Page", "⌘R"},
    {IDC_RELOAD_BYPASSING_CACHE, "Reload Ignoring Cache", "⇧⌘R"},
    {IDC_STOP, "Stop Loading", "⌘."},
    {IDC_BACK, "Back", "⌘["},
    {IDC_FORWARD, "Forward", "⌘]"},
    {IDC_PRINT, "Print", "⌘P"},
    {IDC_SAVE_PAGE, "Save Page As", "⌥⇧⌘S"},
    {IDC_VIEW_SOURCE, "View Page Source", "⌥⌘U"},
    {IDC_DEV_TOOLS, "Developer Tools", "⌥⌘I"},
    {IDC_YOZORA_READER, "Reader View", "⌥⌘R"},
    {IDC_YOZORA_PICTURE_IN_PICTURE, "Picture in Picture", "⌥⌘P"},
    {IDC_ZOOM_PLUS, "Zoom In", "⌘+"},
    {IDC_ZOOM_MINUS, "Zoom Out", "⌘-"},
    {IDC_ZOOM_NORMAL, "Actual Size", "⌘0"},
    {IDC_YOZORA_NEW_SPLIT, "Add Split View", "⌃⇧="},
    {IDC_YOZORA_CLOSE_SPLIT, "Separate Split View", "⌃⇧-"},
    {kAddPage, "Add Page to Whiteboard", "⇧⌘E"},
    {kCapture, "Capture Part of Page", "⇧⌘2"},
    {IDC_BOOKMARK_THIS_TAB, "Bookmark This Page", "⇧⌘D"},
    {IDC_FIND, "Find", "⌘F"},
    {IDC_COPY_URL, "Copy URL", "⇧⌘C"},
    {IDC_YOZORA_NEW_SPACE, "New Space", ""},
    {IDC_YOZORA_CHANGE_ICON, "Change Space Icon", ""},
    {IDC_YOZORA_NEXT_SPACE, "Next Space", "⌥⌘→"},
    {IDC_YOZORA_PREVIOUS_SPACE, "Previous Space", "⌥⌘←"},
    {IDC_NEW_WINDOW, "New Window", "⌘N"},
    {IDC_YOZORA_NEW_LITTLE_WINDOW, "New Little Window", "⌥⌘N"},
    {IDC_NEW_INCOGNITO_WINDOW, "New Private Window", "⇧⌘N"},
    {IDC_CLOSE_WINDOW, "Close Window", "⇧⌘W"},
    {IDC_YOZORA_TOGGLE_SIDEBAR, "Toggle Sidebar", "⌘S"},
    {IDC_YOZORA_PEEK_SIDEBAR, "Show Floating Sidebar", "⌥⌘S"},
    {kMakeDefault, "Set as Default Browser", ""},
};

// An open tab takes precedence over bookmark and history matches even if
// one copy includes a trailing slash or points to a different fragment.
std::string PageKey(const GURL& url) {
  auto key = url.GetWithoutRef().spec();
  if (key.ends_with('/'))
    key.pop_back();
  return key;
}

std::vector<CommandRow> MatchingCommands(const std::vector<std::string>& words,
                                         bool sidebar) {
  std::vector<CommandRow> matches;
  if (words.empty() || (words.size() == 1 && words[0].size() < 2))
    return matches;
  for (const auto& action : kCommands) {
    if (!sidebar && (action.command == IDC_YOZORA_TOGGLE_SIDEBAR ||
                     action.command == IDC_YOZORA_PEEK_SIDEBAR)) {
      continue;
    }
    // Its English name finds a command in every language.
    if (MatchesWords(action.title() + " " + std::string(action.english), words))
      matches.push_back(action);
  }
  std::ranges::stable_sort(matches, {}, [&](const auto& item) {
    return std::pair(!Lowercase(item.title()).starts_with(words[0]),
                     item.title().size());
  });
  if (matches.size() > 2)
    matches.resize(2);
  return matches;
}

std::string SearchLabel(const std::string& engine) {
  return Say("Search with {engine}", {{"engine", engine}});
}

std::string Template(const mojom::SearchEngine& engine) {
  return engine.search_url.contains("%s") ? engine.search_url
                                          : "https://duckduckgo.com/?q=%s";
}
}  // namespace

void WindowController::Query(std::string text, bool autocomplete) {
  const int version = ++query_id_;
  suggestion_timer_.Stop();
  if (search_callback_)
    AnswerSearchSuggestions();
  query_ = std::move(text);
  completion_.clear();
  destinations_.clear();
  actions_.clear();
  suggestions_.clear();
  Schedule();
  std::string trimmed(base::TrimWhitespaceASCII(query_, base::TRIM_ALL));
  auto callback =
      base::BindOnce(&WindowController::Matches, weak_factory_.GetWeakPtr(),
                     version, autocomplete);
  if (WindowState()->little ||
      (command_ == "edit-url" && query_ == initial_text_))
    return;
  if (trimmed.empty()) {
    if (command_ != "edit-url" && !workspace_.IsPrivate())
      GetTopSites(std::move(callback));
    return;
  }
  const auto address = ParseAddress(trimmed);
  if (address.search.empty() && !address.url.is_valid())
    return;
  if (workspace_.IsPrivate()) {
    std::move(callback).Run({});
    return;
  }
  GetSuggestions(trimmed, std::move(callback));
  if (!autocomplete || address.search.empty() ||
      address.search.contains("://") || address.search.contains('@') ||
      !browser_->GetProfile()->GetPrefs()->GetBoolean(
          ::prefs::kSearchSuggestEnabled))
    return;
  suggestion_timer_.Start(
      FROM_HERE, base::Milliseconds(110),
      base::BindOnce(
          [](base::WeakPtr<WindowController> self, int version,
             std::string terms) {
            if (!self || version != self->query_id_ || self->command_.empty() ||
                !self->browser_->GetProfile()->GetPrefs()->GetBoolean(
                    ::prefs::kSearchSuggestEnabled))
              return;
            self->GetSearchSuggestions(
                terms,
                base::BindOnce(&WindowController::Suggested, self, version));
          },
          weak_factory_.GetWeakPtr(), version, address.search));
}

void WindowController::Matches(int version,
                               bool autocomplete,
                               std::vector<mojom::PageSuggestionPtr> pages) {
  if (version != query_id_ || command_.empty())
    return;
  Schedule();
  std::string text(base::TrimWhitespaceASCII(query_, base::TRIM_ALL));
  auto add = [&](Suggestion row, const GURL& url) {
    if (!url.is_valid())
      return;
    row.id += "-" + NumberToString(version);
    destinations_[row.id] = url;
    suggestions_.push_back(std::move(row));
  };
  auto pageRow = [&](const auto& page) {
    const auto& url = page->url;
    std::string id = "page-" + NumberToString(suggestions_.size());
    add({id, page->bookmarked ? "bookmark" : "history",
         page->title.empty() ? SiteLabel(url) : page->title, EditUrl(url),
         PageIcon(url), page->bookmarked},
        url);
  };
  std::set<std::string> seen;
  if (text.empty()) {
    for (const auto& page : pages) {
      if (page->url.SchemeIsHTTPOrHTTPS() &&
          seen.insert(SiteLabel(page->url)).second)
        pageRow(page);
      if (suggestions_.size() >= 5)
        break;
    }
    return;
  }
  const auto words =
      base::SplitString(Lowercase(text), base::kWhitespaceASCII,
                        base::TRIM_WHITESPACE, base::SPLIT_WANT_NONEMPTY);
  const auto prefix = autocomplete ? SitePrefix(text) : std::string();
  const auto frame = Snapshot();
  std::vector<std::pair<int, std::string>> tabs;
  const auto current =
      std::ranges::find(frame.spaces, frame.current, &FrameSpace::id);
  if (current != frame.spaces.end() && !words.empty()) {
    auto match = [&](const auto& id) {
      if (id == frame.selected || !frame.tabs.contains(id))
        return;
      const auto& tab = frame.tabs.at(id);
      const auto title = Lowercase(tab.title);
      const auto address = Lowercase(EditUrl(GURL(tab.url)));
      if (std::ranges::all_of(words, [&](const auto& word) {
            return address.contains(word) || title.contains(word);
          }))
        tabs.emplace_back(address.starts_with(words.front()) ? 0
                          : title.starts_with(words.front()) ? 1
                                                             : 2,
                          id);
    };
    auto walk = [&](auto& self, const std::vector<Shortcut>& nodes) -> void {
      for (const auto& node : nodes) {
        if (node.is_folder)
          self(self, node.children);
        else
          match(node.id);
      }
    };
    walk(walk, frame.favorites);
    walk(walk, current->pinned);
    for (const auto& id : current->tabs)
      match(id);
    std::ranges::stable_sort(tabs, {}, &std::pair<int, std::string>::first);
    if (tabs.size() > 4)
      tabs.resize(4);
  }
  auto addTab = [&](const std::string& id) {
    const auto& tab = frame.tabs.at(id);
    const auto row = "tab-" + NumberToString(suggestions_.size()) + "-" +
                     NumberToString(version);
    suggestions_.push_back({.id = row,
                            .kind = "tab",
                            .title = tab.title,
                            .detail = Say("Switch to Tab"),
                            .icon = tab.icon,
                            .built_in = GURL(tab.url).SchemeIs("chrome")});
    actions_[row] = id;
    seen.insert(PageKey(GURL(tab.url)));
  };
  std::string top;
  if (!prefix.empty()) {
    for (const auto& [rank, id] : tabs) {
      const auto& tab = frame.tabs.at(id);
      if (GURL(tab.url).SchemeIsHTTPOrHTTPS() && tab.host.starts_with(prefix)) {
        top = id;
        addTab(id);
        completion_ = text + tab.host.substr(prefix.size());
        break;
      }
    }
    if (top.empty()) {
      for (const auto& page : pages) {
        if (!page->url.SchemeIsHTTPOrHTTPS())
          continue;
        const auto host = SiteLabel(page->url);
        if (!host.starts_with(prefix))
          continue;
        const auto front = page->url.DeprecatedGetOriginAsURL();
        const auto found = std::ranges::find_if(
            pages, [&](const auto& p) { return p->url == front; });
        const auto title =
            found == pages.end() ? std::string() : (*found)->title;
        add({"site", "history", title.empty() ? host : title,
             title.empty() ? std::string() : host, PageIcon(front)},
            front);
        seen.insert(PageKey(front));
        completion_ = text + host.substr(prefix.size());
        break;
      }
    }
  }
  const auto parsed = ParseAddress(text);
  const auto engine = SearchEngine();
  const auto dest = parsed.Resolve(Template(*engine));
  if (!parsed.search.empty()) {
    add({"typed",
         "search",
         parsed.search,
         SearchLabel(engine->name.empty() ? "DuckDuckGo" : engine->name),
         {}},
        dest);
  } else if (!top.empty() || !seen.contains(PageKey(dest))) {
    auto title = EditUrl(dest);
    add({.id = "typed",
         .kind = "url",
         .title = title.empty() ? dest.spec() : title,
         .detail = Say("Open"),
         .built_in = dest.SchemeIs("chrome")},
        dest);
  }
  seen.insert(PageKey(dest));
  for (const auto& [rank, id] : tabs)
    if (id != top)
      addTab(id);
  for (bool bookmark : {true, false}) {
    int room = bookmark ? 3 : 8;
    for (const auto& page : pages) {
      if (room <= 0 || suggestions_.size() >= 8)
        break;
      if (page->bookmarked != bookmark || !page->url.SchemeIsHTTPOrHTTPS() ||
          !seen.insert(PageKey(page->url)).second)
        continue;
      pageRow(page);
      --room;
    }
  }
  size_t i = std::min<size_t>(suggestions_.size(), 1);
  int room = 2;
  for (const auto& page : MatchingPages(words)) {
    const auto url = ParseAddress(page.address).url;
    // An open tab with the page is among the results already.
    if (!url.is_valid() || !seen.insert(PageKey(url)).second)
      continue;
    const std::string id =
        "built-in-" + NumberToString(i) + "-" + NumberToString(version);
    destinations_[id] = url;
    suggestions_.insert(suggestions_.begin() + i++,
                        Suggestion{.id = id,
                                   .kind = "page",
                                   .title = page.title(),
                                   .detail = std::string(page.address),
                                   .built_in = true,
                                   .key = std::string(page.key)});
    if (--room == 0)
      break;
  }
  for (const auto& command : MatchingCommands(words, !HasBars())) {
    const std::string id =
        "action-" + NumberToString(i) + "-" + NumberToString(version);
    actions_[id] = NumberToString(command.command);
    suggestions_.insert(suggestions_.begin() + i++,
                        Suggestion{id,
                                   "action",
                                   std::string(command.title()),
                                   std::string(command.key),
                                   {}});
  }
}

void WindowController::Suggested(int version,
                                 const std::vector<std::string>& terms) {
  if (version != query_id_ || command_.empty() || workspace_.IsPrivate())
    return;
  const auto pattern = Template(*SearchEngine());
  const auto query = Lowercase(ParseAddress(query_).search);
  int index = 0;
  for (const auto& term : terms) {
    if (term.empty() || term.size() > 2048 || Lowercase(term) == query)
      continue;
    const auto url = Address{GURL(), term}.Resolve(pattern);
    if (!url.is_valid() ||
        std::ranges::any_of(destinations_,
                            [&](const auto& row) { return row.second == url; }))
      continue;
    std::string id =
        "suggestion-" + NumberToString(index) + "-" + NumberToString(version);
    destinations_[id] = url;
    suggestions_.push_back({id, "suggestion", term, {}, {}});
    if (++index >= 5)
      break;
  }
  Schedule();
}

void WindowController::Accept(std::string id,
                              std::string text,
                              bool alternate) {
  const bool split = command_ == "split" && !selected_.empty();
  const bool edit = command_ == "edit-url" && !alternate;
  const std::string previous = selected_;
  if (!id.empty() && actions_.contains(id)) {
    const auto action = actions_.at(id);
    Dismiss();
    if (id.starts_with("tab-")) {
      Select(action);
      if (split && action != previous)
        SplitTabs(previous, action, base::DoNothing());
      return;
    }
    int code;
    if (!base::StringToInt(action, &code))
      return;
    switch (code) {
      case kCapture:
        Choose("capture", previous);
        return;
      case kAddPage:
        Choose("add-page", previous);
        return;
      case kMakeDefault:
        Choose("make-default", previous);
        return;
      default:
        if (!Command(code) && chrome::IsCommandEnabled(browser_, code))
          chrome::ExecuteCommand(browser_, code);
        return;
    }
  }
  if (id.empty() && base::TrimWhitespaceASCII(text, base::TRIM_ALL).empty()) {
    Dismiss();
    FocusPage();
    return;
  }
  const auto found = destinations_.find(id);
  const GURL destination =
      found == destinations_.end()
          ? ParseAddress(text).Resolve(Template(*SearchEngine()))
          : found->second;
  if (!destination.is_valid())
    return;
  Dismiss();
  // A private window cannot show Settings, the history and a few others. They
  // open in a regular window, which comes to the front.
  if (workspace_.IsPrivate() && !IsURLAllowedInIncognito(destination)) {
    ShowSingletonTabOverwritingNTP(&*browser_, destination,
                                   NavigateParams::IGNORE_AND_NAVIGATE);
    return;
  }
  auto* model = browser_->GetTabStripModel();
  auto* active = model->GetActiveWebContents();
  // A page of the browser that is open already comes to the front. With ⌘ a
  // second one opens, and where the first cannot be half of the new split.
  auto* open = alternate ? nullptr : workspace_.FindPage(destination);
  if (split && open && CanJoinSplit(previous)) {
    const auto& id = workspace_.tabs_.at(open).id;
    if (id == previous || !CanJoinSplit(id))
      open = nullptr;
  }
  if (active && (edit || WindowState()->little ||
                 (!open && workspace_.EmptyPage(active)))) {
    Navigate(destination);
  } else {
    if (open)
      workspace_.OpenOnce(destination);
    else
      workspace_.Open(destination);
    if (split) {
      auto it = workspace_.tabs_.find(model->GetActiveWebContents());
      if (it != workspace_.tabs_.end() && it->second.id != previous)
        SplitTabs(previous, it->second.id, base::DoNothing());
    }
  }
  FocusPage();
}
}  // namespace yozora
