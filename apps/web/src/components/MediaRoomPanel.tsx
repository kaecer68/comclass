import { useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track, type RemoteTrack } from 'livekit-client';
import { Button, GlassPanel, useToast } from '@comclass/ui';
import { apiClient, getErrorMessage, getToken } from '../lib/api-client.js';
import {
  isTeacherParticipant,
  teacherMediaPresence,
  viewerMediaStatusText,
  type TeacherMediaPresence,
} from './media-room-status.js';

interface MediaRoomPanelProps {
  sessionId: string;
  sessionStatus: string;
  sessionToken?: string;
}

export function MediaRoomPanel({
  sessionId,
  sessionStatus,
  sessionToken,
}: MediaRoomPanelProps) {
  const toast = useToast();
  const roomRef = useRef<Room | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteRef = useRef<HTMLDivElement>(null);
  const [connected, setConnected] = useState(false);
  const [joining, setJoining] = useState(false);
  const [canPublish, setCanPublish] = useState(false);
  const [teacherPresence, setTeacherPresence] =
    useState<TeacherMediaPresence>('absent');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      roomRef.current?.disconnect();
      roomRef.current = null;
    };
  }, []);

  function syncTeacherPresence(room: Room) {
    setTeacherPresence(teacherMediaPresence(room.remoteParticipants.values()));
  }

  async function join() {
    const token = getToken();
    if (!token && !sessionToken) return;
    setJoining(true);
    setError(null);
    try {
      const issued = await apiClient.getLiveKitToken(sessionId, token, sessionToken);
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;
      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        const element = track.attach();
        element.classList.add('w-full', 'rounded-xl', 'bg-black');
        if (track.kind === Track.Kind.Video) {
          remoteRef.current?.appendChild(element);
        } else {
          element.setAttribute('autoplay', 'true');
          remoteRef.current?.appendChild(element);
        }
        syncTeacherPresence(room);
      });
      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        for (const element of track.detach()) element.remove();
        syncTeacherPresence(room);
      });
      room.on(RoomEvent.ParticipantConnected, () => syncTeacherPresence(room));
      room.on(RoomEvent.ParticipantDisconnected, (participant) => {
        if (isTeacherParticipant(participant)) {
          remoteRef.current?.replaceChildren();
        }
        syncTeacherPresence(room);
      });
      room.on(RoomEvent.TrackMuted, () => syncTeacherPresence(room));
      room.on(RoomEvent.TrackUnmuted, () => syncTeacherPresence(room));
      room.on(RoomEvent.LocalTrackPublished, (publication) => {
        if (publication.track && localVideoRef.current) {
          publication.track.attach(localVideoRef.current);
        }
      });
      room.on(RoomEvent.Disconnected, () => {
        setConnected(false);
        setTeacherPresence('absent');
      });
      await room.connect(issued.url, issued.token);
      setCanPublish(issued.canPublish);
      setConnected(true);
      syncTeacherPresence(room);
      if (issued.canPublish) {
        await room.localParticipant.enableCameraAndMicrophone();
      }
    } catch (cause) {
      setError(getErrorMessage(cause));
      toast.show({ title: '無法加入音視訊', description: getErrorMessage(cause), variant: 'error' });
      roomRef.current?.disconnect();
      roomRef.current = null;
      setConnected(false);
      setTeacherPresence('absent');
    } finally {
      setJoining(false);
    }
  }

  function leave() {
    roomRef.current?.disconnect();
    roomRef.current = null;
    setConnected(false);
    setCanPublish(false);
    setTeacherPresence('absent');
    localVideoRef.current?.replaceChildren();
    remoteRef.current?.replaceChildren();
    for (const element of localVideoRef.current?.querySelectorAll('video') ?? []) element.remove();
  }

  const statusText = !connected
    ? '加入後會等待老師上線；老師發布攝影機／麥克風時會自動顯示。'
    : canPublish
      ? '已發布攝影機與麥克風；錄影會錄下這個房間。'
      : viewerMediaStatusText(teacherPresence);

  if (sessionStatus === 'ended') {
    return (
      <GlassPanel className="mt-4 rounded-2xl p-4">
        <h2 className="text-lg font-bold">課堂音視訊</h2>
        <p className="mt-2 text-sm text-text-secondary">課堂已結束，音視訊房間已關閉。</p>
      </GlassPanel>
    );
  }

  return (
    <GlassPanel className="mt-4 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">課堂音視訊</h2>
        {connected ? (
          <Button variant="secondary" className="min-h-12" onClick={leave}>
            離開音視訊
          </Button>
        ) : (
          <Button className="min-h-12" disabled={joining} onClick={() => void join()}>
            {joining ? '加入中…' : '加入音視訊'}
          </Button>
        )}
      </div>
      <p
        className="mt-2 text-sm text-text-secondary"
        role="status"
        aria-live="polite"
      >
        {statusText}
      </p>
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
      <div className={connected ? 'mt-3 grid gap-2' : 'hidden'}>
        <video
          ref={localVideoRef}
          className={canPublish ? 'w-full rounded-xl bg-black' : 'hidden'}
          muted
          playsInline
          autoPlay
          aria-label="本機攝影機"
        />
        <div ref={remoteRef} className="grid gap-2" />
      </div>
    </GlassPanel>
  );
}
