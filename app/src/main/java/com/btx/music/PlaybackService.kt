package com.btx.music

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.IBinder

private const val CHANNEL = "playback"

/** Notificação e controles na tela de bloqueio. */
class PlaybackService : Service() {
    companion object {
        private var title = "BTX Music +"
        private var artist = ""
        private var playing = false
        private var running: PlaybackService? = null

        fun show(context: Context, newTitle: String, newArtist: String, isPlaying: Boolean) {
            title = newTitle
            artist = newArtist
            playing = isPlaying
            val service = running
            if (service != null) service.update()
            else if (isPlaying) context.startForegroundService(Intent(context, PlaybackService::class.java))
        }

        private fun command(name: String) {
            MainActivity.instance?.js("window.BTX&&BTX.media('$name')")
        }
    }

    private lateinit var session: MediaSession

    override fun onCreate() {
        super.onCreate()
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "Reprodução", NotificationManager.IMPORTANCE_LOW)
        )
        session = MediaSession(this, "BTX")
        session.setCallback(object : MediaSession.Callback() {
            override fun onPlay() = command("play")
            override fun onPause() = command("pause")
            override fun onSkipToNext() = command("next")
            override fun onSkipToPrevious() = command("prev")
        })
        session.isActive = true
        running = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        update()
        intent?.action?.let { command(it) }
        return START_NOT_STICKY
    }

    private fun update() {
        session.setMetadata(
            MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .build()
        )
        session.setPlaybackState(
            PlaybackState.Builder()
                .setActions(566L)
                .setState(
                    if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
                    -1L,
                    if (playing) 1f else 0f
                )
                .build()
        )
        startForeground(1, build())
    }

    private fun action(icon: Int, label: String, name: String, code: Int): Notification.Action {
        val pending = PendingIntent.getService(
            this, code, Intent(this, PlaybackService::class.java).setAction(name),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return Notification.Action.Builder(Icon.createWithResource(this, icon), label, pending).build()
    }

    private fun build(): Notification {
        val openApp = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
        )
        val toggle = if (playing) action(android.R.drawable.ic_media_pause, "Pausar", "pause", 2)
        else action(android.R.drawable.ic_media_play, "Tocar", "play", 3)
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(artist)
            .setContentIntent(openApp)
            .setOngoing(playing)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(action(android.R.drawable.ic_media_previous, "Anterior", "prev", 1))
            .addAction(toggle)
            .addAction(action(android.R.drawable.ic_media_next, "Próxima", "next", 4))
            .setStyle(
                Notification.MediaStyle()
                    .setMediaSession(session.sessionToken)
                    .setShowActionsInCompactView(0, 1, 2)
            )
            .build()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        running = null
        session.release()
        super.onDestroy()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        MainActivity.instance?.finish()
        stopSelf()
    }
}
