/**
 * Run in every frame of a page to put its video in a small window that floats
 * over everything, or, if one of its videos is there already, to bring it
 * back. Of several videos it takes one that is playing, and of those the
 * largest. Returns whether the frame had a video to act on.
 */
export const PICTURE_IN_PICTURE_SCRIPT = `(() => {
  if (document.pictureInPictureElement) {
    void document.exitPictureInPicture().catch(() => {});
    return true;
  }
  const size = (video) => video.videoWidth * video.videoHeight;
  const videos = [...document.querySelectorAll('video')].filter(
    (video) => video.readyState > 0 && !video.disablePictureInPicture && size(video) > 0,
  );
  const playing = videos.filter((video) => !video.paused && !video.ended);
  const [video] = (playing.length > 0 ? playing : videos).sort((a, b) => size(b) - size(a));
  if (!video) return false;
  void video.requestPictureInPicture().catch(() => {});
  return true;
})()`;
