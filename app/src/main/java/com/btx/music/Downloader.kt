package com.btx.music

import android.content.ContentValues
import android.content.Context
import android.os.Environment
import android.provider.MediaStore
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import java.io.File

/** Download de MP3. Os métodos são demorados: chamar fora da tela principal. */
object Downloader {
    private var ready = false

    private fun init(context: Context) {
        if (ready) return
        YoutubeDL.getInstance().init(context)
        FFmpeg.getInstance().init(context)
        ready = true
    }

    fun update(context: Context) {
        init(context)
        YoutubeDL.getInstance().updateYoutubeDL(context, YoutubeDL.UpdateChannel.STABLE)
    }

    fun download(context: Context, url: String, onProgress: (Int) -> Unit): String {
        init(context)
        val dir = File(context.cacheDir, "rip")
        dir.deleteRecursively()
        check(dir.mkdirs()) { "Não foi possível criar a pasta temporária" }
        try {
            val request = YoutubeDLRequest(url)
            request.addOption("--no-playlist")
            request.addOption("-x")
            request.addOption("--audio-format", "mp3")
            request.addOption("--audio-quality", "0")
            request.addOption("--embed-metadata")
            request.addOption("-o", "${dir.absolutePath}/%(title).80B.%(ext)s")
            YoutubeDL.getInstance().execute(request, "btx") { progress, _, _ ->
                onProgress(progress.toInt().coerceIn(0, 100))
            }
            val mp3 = dir.listFiles()?.firstOrNull { it.extension == "mp3" }
                ?: error("O MP3 não foi gerado")
            save(context, mp3)
            return mp3.name
        } finally {
            dir.deleteRecursively()
        }
    }

    private fun save(context: Context, file: File) {
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, file.name)
            put(MediaStore.MediaColumns.MIME_TYPE, "audio/mpeg")
            put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_MUSIC}/BTX")
        }
        val uri = resolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values)
            ?: error("Não foi possível salvar")
        try {
            val output = resolver.openOutputStream(uri) ?: error("Não foi possível salvar")
            output.use { out -> file.inputStream().use { it.copyTo(out) } }
        } catch (e: Exception) {
            resolver.delete(uri, null, null)
            throw e
        }
    }
}
