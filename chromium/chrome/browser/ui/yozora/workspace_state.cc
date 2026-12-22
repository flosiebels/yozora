// Copyright 2026 The Yozora Authors
// SPDX-License-Identifier: GPL-3.0-only

#include "chrome/browser/ui/yozora/workspace_state.h"

#include <algorithm>
#include <array>
#include <set>
#include <utility>

#include "base/json/json_reader.h"
#include "base/json/json_writer.h"
#include "base/strings/string_util.h"
#include "base/uuid.h"

namespace yozora {
namespace {

constexpr char kDefault[] = "default";
constexpr size_t kMaxDocument = 1024 * 1024;
constexpr size_t kMaxPinnedExtensions = 100;

bool IsExtensionId(std::string_view id) {
  return id.size() == 32 &&
         std::ranges::all_of(id, [](char c) { return c >= 'a' && c <= 'p'; });
}

// Saved tabs keep the PNG the tab strip displayed at their home page.
// Never interpret an arbitrary saved string as a URL to fetch when resting.
bool StoredIcon(std::string_view icon) {
  return icon.size() <= 32768 && icon.starts_with("data:image/png;base64,");
}

bool Contains(const base::ListValue* list, std::string_view id) {
  return list && std::ranges::any_of(*list, [&](const auto& entry) {
           return entry.is_string() && entry.GetString() == id;
         });
}

void Unlink(base::ListValue* list, std::string_view id) {
  if (list) {
    list->EraseIf([&](const auto& entry) {
      return entry.is_string() && entry.GetString() == id;
    });
  }
}

base::DictValue NewSpace(const std::string& profile,
                         const std::string& id,
                         std::string name,
                         std::string icon) {
  base::DictValue space;
  space.Set("id", id);
  space.Set("name", std::move(name));
  space.Set("icon", std::move(icon));
  space.Set("pinned", base::ListValue());
  auto* theme = space.EnsureDict("theme");
  theme->Set("colors", base::ListValue());
  theme->Set("grain", 0.0);
  theme->Set("opacity", 0.5);
  if (profile != kDefault) {
    space.Set("profile", profile);
  }
  return space;
}

std::string Accent(const base::DictValue& space) {
  const auto* colors = space.FindListByDottedPath("theme.colors");
  if (colors && !colors->empty() && colors->front().is_string()) {
    const auto& value = colors->front().GetString();
    if (value.size() == 7 && value[0] == '#' &&
        std::ranges::all_of(value.substr(1), base::IsHexDigit<char>)) {
      return value;
    }
  }
  return {};
}

}  // namespace

void TabPlayback::Observe(const GURL& url, bool sounding, base::TimeTicks now) {
  // A fragment change keeps the same player. A navigation forgets it.
  if (!page_.EqualsIgnoringRef(url)) {
    page_ = url;
    state_ = sounding ? State::kPlaying : State::kHidden;
    settling_until_ = {};
  } else if (now >= settling_until_) {
    if (sounding && (!sounding_ || visible()))
      state_ = State::kPlaying;
    else if (!sounding && playing())
      state_ = State::kPaused;
  }
  sounding_ = sounding;
}

void TabPlayback::Toggle(base::TimeTicks now) {
  if (!visible())
    return;
  state_ = playing() ? State::kPaused : State::kPlaying;
  // Sound indicators can lag a pause or resume by a few seconds.
  settling_until_ = now + base::Seconds(3);
}

bool OrderAdjacent(std::vector<std::string>& order,
                   const std::string& left,
                   const std::string& right) {
  const auto a = std::ranges::find(order, left);
  const auto b = std::ranges::find(order, right);
  if (a == order.end() || b == order.end() || a == b || a + 1 == b)
    return false;
  if (a < b)
    std::rotate(a + 1, b, b + 1);
  else
    std::rotate(b, b + 1, a + 1);
  return true;
}

bool ValidTheme(const base::DictValue& theme) {
  const auto* colors = theme.FindList("colors");
  auto opacity = theme.FindDouble("opacity");
  auto grain = theme.FindDouble("grain");
  if (!colors || colors->size() > 3 || !opacity || !grain || *opacity < 0.3 ||
      *opacity > 0.8 || *grain < 0 || *grain > 1)
    return false;
  return std::ranges::all_of(*colors, [](const base::Value& color) {
    const auto* text = color.GetIfString();
    return text && text->size() == 7 && text->front() == '#' &&
           std::ranges::all_of(text->substr(1), base::IsHexDigit<char>);
  });
}

std::string NewId(std::string_view prefix) {
  std::string id = base::Uuid::GenerateRandomV4().AsLowercaseString();
  std::erase(id, '-');
  return std::string(prefix) + id.substr(0, 12);
}

std::string StringOr(const base::DictValue& dict,
                     std::string_view key,
                     std::string_view fallback) {
  const std::string* value = dict.FindString(key);
  return value ? *value : std::string(fallback);
}

WorkspaceState::WorkspaceState(std::string profile)
    : profile_(std::move(profile)) {
  Load({});
}

WorkspaceState::~WorkspaceState() = default;

void WorkspaceState::Load(std::string_view stored) {
  if (profile_ == "private") {
    // Private windows always start with their own uncoloured, dark space.
    // They neither import regular spaces nor produce a saved document.
    writable_ = false;
    needs_initial_space_ = false;
    data_.clear();
    auto space = NewSpace(profile_, NewId("s_"), "Private", "🕶️");
    auto* theme = space.EnsureDict("theme");
    theme->EnsureList("colors")->Append("#17151c");
    theme->Set("opacity", 0.8);
    data_.EnsureList("spaces")->Append(std::move(space));
    UpdateSpaces();
    return;
  }
  auto parsed = stored.size() <= kMaxDocument
                    ? base::JSONReader::ReadDict(stored, base::JSON_PARSE_RFC)
                    : std::nullopt;
  const int version = parsed ? parsed->FindInt("version").value_or(0) : 0;
  writable_ = stored.empty() ||
              ((version == 1 || version == 2) && parsed->FindList("spaces"));
  data_ = parsed && writable_ ? std::move(*parsed) : base::DictValue();
  data_.Set("version", 2);
  if (auto* pins = data_.FindListByDottedPath("settings.pinnedExtensions")) {
    std::set<std::string> seen;
    pins->EraseIf([&](const base::Value& value) {
      const auto* id = value.GetIfString();
      return !id || !IsExtensionId(*id) ||
             seen.size() >= kMaxPinnedExtensions || !seen.insert(*id).second;
    });
  }
  needs_initial_space_ = false;
  UpdateSpaces();
  if (std::ranges::none_of(
          spaces_, [&](const Space& s) { return s.profile == profile_; })) {
    needs_initial_space_ = true;
    const bool first = profile_ == kDefault && !Find("s_personal");
    data_.EnsureList("spaces")->Append(NewSpace(
        profile_, first ? "s_personal" : NewId("s_"), "Personal", "🌙"));
    UpdateSpaces();
  }
}

std::optional<std::string> WorkspaceState::Serialize() const {
  if (!writable_) {
    return std::nullopt;
  }
  auto json = base::WriteJson(data_);
  return json && json->size() <= kMaxDocument ? json : std::nullopt;
}

void WorkspaceState::UpdateSpaces() {
  spaces_.clear();
  std::set<std::string> seen;
  for (const auto& value : *data_.EnsureList("spaces")) {
    const auto* item = value.GetIfDict();
    if (!item) {
      continue;
    }
    const auto id = StringOr(*item, "id");
    if (id.empty() || !seen.insert(id).second) {
      continue;
    }
    spaces_.push_back({id, StringOr(*item, "name", "Space"),
                       StringOr(*item, "icon", "🌙"),
                       StringOr(*item, "profile", kDefault), Accent(*item)});
  }
}

const Space* WorkspaceState::Find(std::string_view id) const {
  const auto it = std::ranges::find(spaces_, id, &Space::id);
  return it == spaces_.end() ? nullptr : &*it;
}

const Space& WorkspaceState::First() const {
  return *std::ranges::find(spaces_, profile_, &Space::profile);
}

bool WorkspaceState::Owns(std::string_view id) const {
  const auto* space = Find(id);
  return space && space->profile == profile_;
}

base::DictValue* WorkspaceState::Record(std::string_view id) {
  for (auto& value : *data_.EnsureList("spaces")) {
    if (auto* item = value.GetIfDict(); item && StringOr(*item, "id") == id) {
      return item;
    }
  }
  return nullptr;
}

std::string WorkspaceState::Add(std::string name) {
  static constexpr auto icons =
      std::to_array({"🌙", "⭐", "🪐", "☄️", "🌌", "🔭", "🌠", "🛰️"});
  std::string id = NewId("s_");
  data_.EnsureList("spaces")->Append(
      NewSpace(profile_, id, name.empty() ? "New Space" : std::move(name),
               icons[spaces_.size() % icons.size()]));
  UpdateSpaces();
  return id;
}

base::DictValue WorkspaceState::Theme(std::string_view id) const {
  base::DictValue result;
  result.Set("colors", base::ListValue());
  result.Set("opacity", 0.5);
  result.Set("grain", 0.0);
  const auto* spaces = data_.FindList("spaces");
  if (id.empty() || !spaces)
    return result;
  for (const auto& value : *spaces) {
    const auto* entry = value.GetIfDict();
    if (!entry || StringOr(*entry, "id") != id)
      continue;
    const auto* theme = entry->FindDict("theme");
    const auto* colors = theme ? theme->FindList("colors") : nullptr;
    if (!colors)
      break;
    base::DictValue saved;
    saved.Set("colors", colors->Clone());
    saved.Set("opacity", theme->FindDouble("opacity").value_or(0.5));
    saved.Set("grain", theme->FindDouble("grain").value_or(0.0));
    if (ValidTheme(saved))
      return saved;
    break;
  }
  return result;
}

bool WorkspaceState::SetTheme(std::string_view id,
                              const base::DictValue& theme) {
  if (!writable_ || !Find(id) || !ValidTheme(theme))
    return false;
  auto* saved = Record(id)->EnsureDict("theme");
  saved->Set("colors", theme.FindList("colors")->Clone());
  saved->Set("opacity", *theme.FindDouble("opacity"));
  saved->Set("grain", *theme.FindDouble("grain"));
  UpdateSpaces();
  return true;
}

bool WorkspaceState::SetIcon(std::string_view id, std::string_view icon) {
  if (!writable_ || !Find(id) || icon.empty() || icon.size() > 64)
    return false;
  Record(id)->Set("icon", icon);
  UpdateSpaces();
  return true;
}

const Space* WorkspaceState::Neighbour(std::string_view id,
                                       bool same_profile) const {
  auto* from = Find(id);
  if (!from)
    return nullptr;
  const Space* before = nullptr;
  bool passed = false;
  for (const auto& entry : spaces_) {
    if (&entry == from) {
      passed = true;
      continue;
    }
    if (same_profile && entry.profile != from->profile)
      continue;
    if (passed)
      return &entry;
    before = &entry;
  }
  return before;
}

std::optional<std::string> WorkspaceState::AfterSpaceChange(
    std::string_view id,
    std::optional<std::string_view> destination) const {
  const auto* space = Find(id);
  if (!writable_ || !space || profile_ == "private")
    return std::nullopt;
  WorkspaceState next(profile_);
  next.writable_ = true;
  next.data_ = data_.Clone();
  if (destination) {
    if (destination->empty() || *destination == space->profile ||
        *destination == "private")
      return std::nullopt;
    auto* entry = next.Record(id);
    if (*destination == kDefault)
      entry->Remove("profile");
    else
      entry->Set("profile", *destination);
    return next.Serialize();
  }
  if (spaces_.size() < 2)
    return std::nullopt;
  // Collect direct and nested pins from their lists, including collapsed
  // folders. A corrupt folder cycle must never cause recursive removal.
  std::set<std::string> pins;
  auto collect = [&](const base::ListValue* values) {
    if (!values)
      return;
    for (const auto& value : *values) {
      if (value.is_string())
        pins.insert(value.GetString());
    }
  };
  collect(next.Record(id)->FindList("pinned"));
  if (auto* folders = next.data_.FindList("folders")) {
    folders->EraseIf([&](const auto& value) {
      const auto* folder = value.GetIfDict();
      if (!folder || StringOr(*folder, "spaceId") != id)
        return false;
      collect(folder->FindList("children"));
      return true;
    });
  }
  if (auto* routes = next.data_.FindListByDottedPath("settings.linkRoutes")) {
    routes->EraseIf([&](const auto& value) {
      return value.is_dict() && StringOr(value.GetDict(), "spaceId") == id;
    });
  }
  next.data_.EnsureList("spaces")->EraseIf([&](const auto& value) {
    return value.is_dict() && StringOr(value.GetDict(), "id") == id;
  });
  // Keep any record still used by another space or a profile's favorites.
  if (auto* tabs = next.data_.FindDict("tabs")) {
    const auto* favorites = next.data_.FindDict("favoritesOf");
    for (const auto& pin : pins) {
      const auto* tab = tabs->FindDict(pin);
      if (!tab || StringOr(*tab, "placement") != "pinned" ||
          Contains(next.data_.FindList("favorites"), pin) ||
          !next.SpaceForShortcut(pin).empty())
        continue;
      bool favorite = false;
      if (favorites) {
        for (auto item : *favorites)
          favorite |= Contains(item.second.GetIfList(), pin);
      }
      if (!favorite)
        tabs->Remove(pin);
    }
  }
  return next.Serialize();
}

const base::ListValue* WorkspaceState::FavoriteIds() const {
  const auto* other = data_.FindDict("favoritesOf");
  return profile_ == kDefault ? data_.FindList("favorites")
                              : (other ? other->FindList(profile_) : nullptr);
}

base::ListValue* WorkspaceState::FavoriteIds() {
  return profile_ == kDefault
             ? data_.EnsureList("favorites")
             : data_.EnsureDict("favoritesOf")->EnsureList(profile_);
}

bool WorkspaceState::IsFavorite(std::string_view id) const {
  return Contains(FavoriteIds(), id);
}

std::vector<Shortcut> WorkspaceState::ReadShortcuts(
    const base::ListValue* ids,
    std::string_view space) const {
  std::vector<Shortcut> result;
  const auto* tabs = data_.FindDict("tabs");
  const auto* folders = data_.FindList("folders");
  std::set<std::string> visited;
  auto visit = [&](auto& self, const base::ListValue* list,
                   std::vector<Shortcut>& out, int depth) -> void {
    if (!list || depth > 12) {
      return;
    }
    for (const auto& item : *list) {
      if (!item.is_string() || !visited.insert(item.GetString()).second) {
        continue;
      }
      const auto& id = item.GetString();
      if (folders && id.starts_with("f_")) {
        for (const auto& folder : *folders) {
          if (folder.is_dict() && StringOr(folder.GetDict(), "id") == id &&
              StringOr(folder.GetDict(), "spaceId") == space) {
            Shortcut entry{id,
                           StringOr(folder.GetDict(), "name", "Folder"),
                           GURL(),
                           {},
                           true};
            entry.collapsed =
                folder.GetDict().FindBool("collapsed").value_or(false);
            self(self, folder.GetDict().FindList("children"), entry.children,
                 depth + 1);
            out.push_back(std::move(entry));
            break;
          }
        }
        continue;
      }
      const auto* tab = tabs ? tabs->FindDict(id) : nullptr;
      const auto* home = tab ? tab->FindDict("home") : nullptr;
      if (!home) {
        continue;
      }
      GURL url(StringOr(*home, "url"));
      if (!url.is_valid() || !url.SchemeIsHTTPOrHTTPS()) {
        continue;
      }
      out.push_back(
          {id,
           StringOr(*home, "title", StringOr(*home, "pageTitle", url.host())),
           url,
           {}});
      if (auto* icon = home->FindString("favicon"); icon && StoredIcon(*icon))
        out.back().icon = *icon;
    }
  };
  visit(visit, ids, result, 0);
  return result;
}

std::vector<Shortcut> WorkspaceState::Favorites() const {
  return ReadShortcuts(FavoriteIds(), {});
}

std::vector<Shortcut> WorkspaceState::Pinned(std::string_view space) const {
  if (Owns(space)) {
    for (const auto& item : *data_.FindList("spaces")) {
      if (item.is_dict() && StringOr(item.GetDict(), "id") == space) {
        return ReadShortcuts(item.GetDict().FindList("pinned"), space);
      }
    }
  }
  return {};
}

std::string WorkspaceState::AddFolder(std::string_view space,
                                      std::string name) {
  if (!Owns(space) || name.empty() || name.size() > 320) {
    return {};
  }
  auto id = NewId("f_");
  base::DictValue folder;
  folder.Set("id", id);
  folder.Set("name", std::move(name));
  folder.Set("spaceId", space);
  folder.Set("children", base::ListValue());
  folder.Set("collapsed", false);
  data_.EnsureList("folders")->Append(std::move(folder));
  Record(space)->EnsureList("pinned")->Append(id);
  return id;
}

base::DictValue* WorkspaceState::Folder(std::string_view id) {
  for (auto& item : *data_.EnsureList("folders")) {
    auto* entry = item.GetIfDict();
    if (entry && StringOr(*entry, "id") == id &&
        Owns(StringOr(*entry, "spaceId")))
      return entry;
  }
  return nullptr;
}

bool WorkspaceState::Rename(std::string_view id, std::string name) {
  auto text = base::TrimWhitespaceASCII(name, base::TRIM_ALL);
  if (text.size() > 320)
    return false;
  if (Find(id)) {
    if (!writable_ || text.empty())
      return false;
    Record(id)->Set("name", text);
    UpdateSpaces();
    return true;
  }
  if (auto* folder = Folder(id)) {
    if (text.empty())
      return false;
    folder->Set("name", text);
    return true;
  }
  if (!IsFavorite(id) && !Owns(SpaceForShortcut(id)))
    return false;
  auto* tab = data_.EnsureDict("tabs")->FindDict(id);
  auto* home = tab ? tab->FindDict("home") : nullptr;
  if (!home)
    return false;
  home->Set("title", text.empty() ? base::Value() : base::Value(text));
  return true;
}

bool WorkspaceState::Collapse(std::string_view id) {
  auto* folder = Folder(id);
  if (!folder)
    return false;
  folder->Set("collapsed", !folder->FindBool("collapsed").value_or(false));
  return true;
}

bool WorkspaceState::Ungroup(std::string_view id) {
  const auto* folder = Folder(id);
  if (!folder)
    return false;
  auto space = StringOr(*folder, "spaceId");
  auto* list = Record(space)->EnsureList("pinned");
  if (!Contains(list, id)) {
    for (auto& item : *data_.EnsureList("folders")) {
      auto* entry = item.GetIfDict();
      if (entry && entry != folder && StringOr(*entry, "spaceId") == space &&
          Contains(entry->FindList("children"), id)) {
        list = entry->EnsureList("children");
        break;
      }
    }
  }
  auto at = std::ranges::find_if(*list, [&](const auto& entry) {
    return entry.is_string() && entry.GetString() == id;
  });
  if (at == list->end())
    return false;
  at = list->erase(at);
  if (const auto* children = folder->FindList("children")) {
    for (const auto& child : *children) {
      if (child.is_string() && child.GetString() != id)
        at = list->Insert(at, child.Clone()) + 1;
    }
  }
  data_.EnsureList("folders")->EraseIf([&](const auto& entry) {
    return entry.is_dict() && StringOr(entry.GetDict(), "id") == id;
  });
  return true;
}

bool WorkspaceState::MoveFolder(std::string_view id,
                                std::string_view space,
                                std::string_view parent,
                                size_t index) {
  auto* folder = Folder(id);
  if (!folder || !Owns(space))
    return false;
  const auto source = StringOr(*folder, "spaceId");
  auto* target = Record(space)->EnsureList("pinned");
  if (!parent.empty()) {
    auto* into = Folder(parent);
    if (!into || StringOr(*into, "spaceId") != space)
      return false;
    target = into->EnsureList("children");
  }
  // Inspect the entire subtree before changing it. Refuse cycles, including
  // cycles already present in an imported session.
  std::set<std::string> tree;
  auto collect = [&](auto& self, base::DictValue& node, int depth) -> bool {
    auto key = StringOr(node, "id");
    if (depth > 12 || key == parent || !tree.insert(key).second ||
        StringOr(node, "spaceId") != source)
      return false;
    if (const auto* children = node.FindList("children")) {
      for (const auto& child : *children) {
        if (!child.is_string() || !child.GetString().starts_with("f_"))
          continue;
        auto* next = Folder(child.GetString());
        if (!next || !self(self, *next, depth + 1))
          return false;
      }
    }
    return true;
  };
  if (!collect(collect, *folder, 0))
    return false;
  Unlink(Record(source)->FindList("pinned"), id);
  for (auto& item : *data_.EnsureList("folders")) {
    auto* node = item.GetIfDict();
    if (!node || StringOr(*node, "spaceId") != source)
      continue;
    Unlink(node->FindList("children"), id);
    if (tree.contains(StringOr(*node, "id")))
      node->Set("spaceId", space);
  }
  target->Insert(target->begin() + std::min(index, target->size()),
                 base::Value(id));
  return true;
}

bool WorkspaceState::SaveShortcut(const std::string& id,
                                  const GURL& url,
                                  std::string title,
                                  std::string_view space,
                                  bool favorite,
                                  std::string_view folder,
                                  size_t index,
                                  std::string icon) {
  if (id.empty() || id.starts_with("f_") || (favorite && !folder.empty()) ||
      !Owns(space) || !url.SchemeIsHTTPOrHTTPS() || !url.is_valid() ||
      (favorite && FavoriteIds()->size() >= 12 && !IsFavorite(id))) {
    return false;
  }
  base::ListValue* into = nullptr;
  if (!folder.empty()) {
    for (auto& value : *data_.EnsureList("folders")) {
      if (value.is_dict() && StringOr(value.GetDict(), "id") == folder &&
          StringOr(value.GetDict(), "spaceId") == space) {
        into = value.GetDict().EnsureList("children");
        break;
      }
    }
    if (!into) {
      return false;
    }
  } else {
    into = favorite ? FavoriteIds() : Record(space)->EnsureList("pinned");
  }
  auto* entries = data_.EnsureDict("tabs");
  if (entries->contains(id) && !IsFavorite(id) && !Owns(SpaceForShortcut(id)))
    return false;
  auto old = entries->Extract(id);
  RemoveShortcut(id);
  if (old && old->is_dict())
    entries->Set(id, std::move(*old));
  auto* tab = entries->EnsureDict(id);
  tab->Set("placement", favorite ? "favorite" : "pinned");
  if (!tab->FindDict("home")) {
    auto* home = tab->EnsureDict("home");
    home->Set("url", url.spec());
    home->Set("pageTitle", std::move(title));
    home->Set("title", base::Value());
    home->Set("favicon",
              StoredIcon(icon) ? base::Value(std::move(icon)) : base::Value());
  }
  into->Insert(into->begin() + std::min(index, into->size()), base::Value(id));
  return true;
}

void WorkspaceState::RemoveShortcut(std::string_view id) {
  if (!IsFavorite(id) && !Owns(SpaceForShortcut(id)))
    return;
  Unlink(FavoriteIds(), id);
  for (auto& value : *data_.EnsureList("spaces")) {
    if (value.is_dict() && Owns(StringOr(value.GetDict(), "id"))) {
      Unlink(value.GetDict().FindList("pinned"), id);
    }
  }
  for (auto& value : *data_.EnsureList("folders")) {
    if (value.is_dict() && Owns(StringOr(value.GetDict(), "spaceId"))) {
      Unlink(value.GetDict().FindList("children"), id);
    }
  }
  data_.EnsureDict("tabs")->Remove(id);
}

std::string WorkspaceState::SpaceForShortcut(std::string_view id) const {
  for (const auto& value : *data_.FindList("spaces")) {
    if (value.is_dict() && Contains(value.GetDict().FindList("pinned"), id)) {
      return StringOr(value.GetDict(), "id");
    }
  }
  const auto* folders = data_.FindList("folders");
  if (folders) {
    for (const auto& value : *folders) {
      if (value.is_dict() &&
          Contains(value.GetDict().FindList("children"), id)) {
        return StringOr(value.GetDict(), "spaceId");
      }
    }
  }
  return {};
}

std::string WorkspaceState::RouteFor(const GURL& url) const {
  const auto* routes = data_.FindListByDottedPath("settings.linkRoutes");
  if (!url.SchemeIsHTTPOrHTTPS() || !routes) {
    return {};
  }
  std::string best;
  size_t longest = 0;
  for (const auto& route : *routes) {
    if (!route.is_dict()) {
      continue;
    }
    auto pattern = StringOr(route.GetDict(), "pattern");
    auto id = StringOr(route.GetDict(), "spaceId");
    const auto slash = pattern.find('/');
    const auto host = pattern.substr(0, slash);
    const auto target = std::string(url.host()) +
                        (url.has_port() ? ":" + std::string(url.port()) : "");
    const auto path = slash == std::string::npos ? "" : pattern.substr(slash);
    if (host.empty() || (target != host && !target.ends_with("." + host)) ||
        !Find(id) ||
        (!path.empty() && url.path() != path &&
         !url.path().starts_with(path + "/"))) {
      continue;
    }
    if (pattern.size() > longest) {
      longest = pattern.size();
      best = id;
    }
  }
  return best;
}

int WorkspaceState::ArchiveHours() const {
  int hours =
      data_.FindIntByDottedPath("settings.archiveAfterHours").value_or(0);
  return hours == 12 || hours == 24 || hours == 168 || hours == 720 ? hours : 0;
}

void WorkspaceState::Archive(const GURL& url,
                             const std::string& title,
                             std::string_view space,
                             double now,
                             std::string_view id) {
  if (!url.SchemeIsHTTPOrHTTPS() || !Owns(space) || url.spec().size() > 2000 ||
      profile_ == "private") {
    return;
  }
  base::DictValue entry;
  entry.Set("id", id.empty() ? NewId("a_") : std::string(id));
  entry.Set("url", url.spec());
  entry.Set("title", base::TruncateUTF8ToByteSize(title, 800));
  entry.Set("spaceId", space);
  entry.Set("profileId", profile_);
  entry.Set("archivedAt", now);
  auto* list = data_.EnsureList("archived");
  list->EraseIf([&](const base::Value& item) {
    return item.is_dict() &&
           StringOr(item.GetDict(), "profileId") == profile_ &&
           (StringOr(item.GetDict(), "url") == url.spec() ||
            (!id.empty() && StringOr(item.GetDict(), "id") == id));
  });
  list->Insert(list->begin(), base::Value(std::move(entry)));
  while (list->size() > 300) {
    list->erase(list->end() - 1);
  }
}

bool WorkspaceState::SetRoute(std::string pattern, std::string space) {
  if (!space.empty() && !Find(space)) {
    return false;
  }
  base::TrimWhitespaceASCII(pattern, base::TRIM_ALL, &pattern);
  if (pattern.empty() || pattern.size() > 2048 ||
      pattern.find_first_of(" \n\r\t\\") != std::string::npos) {
    return false;
  }
  GURL site(pattern.find("://") == std::string::npos ? "https://" + pattern
                                                     : pattern);
  if (!site.is_valid() || !site.SchemeIsHTTPOrHTTPS() || site.has_username() ||
      site.has_password() ||
      (site.host() != "localhost" &&
       site.host().find('.') == std::string_view::npos)) {
    return false;
  }
  pattern = site.host();
  if (pattern.starts_with("www.")) {
    pattern.erase(0, 4);
  }
  if (site.has_port()) {
    pattern += ":";
    pattern += site.port();
  }
  pattern += site.path();
  while (!pattern.empty() && pattern.back() == '/') {
    pattern.pop_back();
  }
  auto* routes = data_.EnsureDict("settings")->EnsureList("linkRoutes");
  auto same = [&](const base::Value& v) {
    return v.is_dict() && StringOr(v.GetDict(), "pattern") == pattern;
  };
  if (!space.empty() && routes->size() >= 200 &&
      !std::ranges::any_of(*routes, same)) {
    return false;
  }
  routes->EraseIf(same);
  if (!space.empty()) {
    base::DictValue entry;
    entry.Set("pattern", pattern);
    entry.Set("spaceId", space);
    routes->Append(std::move(entry));
  }
  return true;
}

bool WorkspaceState::ToggleExtensionPin(const std::string& id) {
  if (!writable_ || !IsExtensionId(id))
    return false;
  auto* pins = data_.EnsureDict("settings")->EnsureList("pinnedExtensions");
  if (Contains(pins, id)) {
    Unlink(pins, id);
  } else {
    if (pins->size() >= kMaxPinnedExtensions)
      return false;
    pins->Append(id);
  }
  return true;
}

bool WorkspaceState::SetArchiveHours(int hours) {
  if (hours != 0 && hours != 12 && hours != 24 && hours != 168 &&
      hours != 720) {
    return false;
  }
  data_.EnsureDict("settings")->Set("archiveAfterHours", hours);
  return true;
}

}  // namespace yozora
