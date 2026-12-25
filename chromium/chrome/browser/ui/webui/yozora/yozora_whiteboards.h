// Copyright 2026 The Yozora Authors
// Part of Yozora, which is free software under the GNU General Public
// License, version 3: see yozora/LICENSE in Yozora's repository.
// SPDX-License-Identifier: GPL-3.0-only

#ifndef CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_WHITEBOARDS_H_
#define CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_WHITEBOARDS_H_

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/containers/flat_map.h"
#include "base/files/file_path.h"
#include "base/memory/scoped_refptr.h"
#include "base/task/sequenced_task_runner.h"

class Profile;

namespace yozora {

// Native capture and page edits must observe the same sequence of revisions.
scoped_refptr<base::SequencedTaskRunner> WhiteboardFiles();

// The result of AddToWhiteboard().
struct WhiteboardCard {
  // The message for the user: a confirmation, or that the whiteboard is full.
  // Empty for any other failure.
  std::string message;
  // The name of the whiteboard and the file name of the new image. Empty if
  // nothing was added, and `image` also if the page was added as a link.
  std::string whiteboard;
  std::string image;
};
WhiteboardCard AddToWhiteboard(const base::FilePath& dir,
                               const std::string& profile,
                               const std::string& url,
                               const std::string& title,
                               int width,
                               int height,
                               const std::vector<uint8_t>& png);

// Whiteboards are boards the user draws and collects things on: shapes,
// arrows, lines drawn by hand, notes, pages kept as cards, pictures of parts
// of pages. What a whiteboard holds is the shell's to say; the browser
// keeps it, because a page cannot write files.
//
// Each whiteboard is a file of text in the profile's folder,
// "Yozora Whiteboards/<id>.json", and its pictures are files in a folder
// beside it, "Yozora Whiteboards/<id>/<name>.png". The names are made by
// the shell and are checked here: letters, digits, "_" and "-", so that no
// name can lead out of the folder.

// Whether `id` can be the name of a whiteboard, and `name` that of a picture.
bool IsWhiteboardId(std::string_view id);
bool IsWhiteboardImage(std::string_view name);

// The folder a profile's whiteboards are in. It is made when first written to.
base::FilePath WhiteboardsDir(Profile* profile);

// What follows reads and writes files, and has to be run where that is
// allowed (not on the thread the interface is drawn on).

// The text of every whiteboard in `dir`, as it was written. With `tidy`,
// the pictures no whiteboard has any more are deleted first: for the first
// reading since the browser started, when no page can still bring one back
// by undoing.
std::vector<std::string> ReadWhiteboards(const base::FilePath& dir, bool tidy);

// Writes and deletes run on one sequence. The expected updatedAt timestamp
// prevents a stale editor from replacing or deleting another window's work.
bool WriteWhiteboard(const base::FilePath& dir,
                     const std::string& id,
                     const std::string& text,
                     double expected);

// Takes the whiteboard `id` away, with its pictures.
bool DeleteWhiteboard(const base::FilePath& dir,
                      const std::string& id,
                      double expected);

// Keeps `png` as the picture `name` of the whiteboard `id`.
bool WriteWhiteboardImage(const base::FilePath& dir,
                          const std::string& id,
                          const std::string& name,
                          const std::vector<uint8_t>& png);

// The picture `name` of the whiteboard `id`, or nothing if there is none.
std::optional<std::vector<uint8_t>> ReadWhiteboardImage(
    const base::FilePath& dir,
    const std::string& id,
    const std::string& name);

// When each capture image was added, in milliseconds since the Unix epoch, by
// "<whiteboard>/<image>".
base::flat_map<std::string, double> WhiteboardImageTimes(
    const base::FilePath& dir);

// Copies the picture `name` of the whiteboard `from` to the whiteboard `to` as
// `new_name`. Returns nothing if there is no such picture, and otherwise
// whether it was written.
std::optional<bool> CopyWhiteboardImage(const base::FilePath& dir,
                                        const std::string& from,
                                        const std::string& name,
                                        const std::string& to,
                                        const std::string& new_name);

}  // namespace yozora

#endif  // CHROME_BROWSER_UI_WEBUI_YOZORA_YOZORA_WHITEBOARDS_H_
