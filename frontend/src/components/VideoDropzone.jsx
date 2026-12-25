import React, { useEffect, useState } from 'react';

const VIDEO_NAME = /\.(mp4|m4v|mov|webm|mkv|avi|3gp)$/i;
const carriesFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');

/** A file dropped beside the box would replace the site with the video, so those drops are ignored. */
export function useKeepDropsOnPage() {
  useEffect(() => {
    const over = (event) => {
      if (!carriesFiles(event) || event.defaultPrevented) return; // the drop box already took it
      event.preventDefault();
      event.dataTransfer.dropEffect = 'none';
    };
    const drop = (event) => {
      if (carriesFiles(event)) event.preventDefault();
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);
}

/** The upload box. It also takes a video dragged onto it, answering with a small swell and a lime pulse. */
export default function VideoDropzone({ onVideo, onReject, children }) {
  const [over, setOver] = useState(false);

  function hover(event) {
    if (!carriesFiles(event)) return;
    event.preventDefault(); // tells the browser this box accepts the file
    event.dataTransfer.dropEffect = 'copy';
    setOver(true);
  }

  return (
    <div
      className={`upload-dropzone droppable ${over ? 'is-over' : ''}`}
      onDragEnter={hover}
      onDragOver={hover}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOver(false);
      }}
      onDrop={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        setOver(false);
        const files = Array.from(event.dataTransfer.files);
        const video = files.find((file) => file.type.startsWith('video/') || VIDEO_NAME.test(file.name));
        if (video) onVideo(video);
        else if (files.length) onReject('That file is not a video. Drop an MP4, MOV or WEBM video.');
      }}
    >
      {children}
    </div>
  );
}
