package com.btx.music

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.os.Environment
import android.provider.MediaStore
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import org.json.JSONObject
import java.io.File

/** Download de MP3. Os métodos são demorados: chamar fora da tela principal. */
object Downloader {
    const val MAX_ITEMS = 100
    private var ready = false

    @Volatile
    var cancelled = false
        private set

    class Saved(val id: Long, val name: String, val size: Long = 0, val freed: String? = null)
    class Item(val url: String, val title: String, val seconds: Double)
    class Playlist(val title: String, val items: List<Item>)

    /** Mantém as linhas de erro do motor, que explicam a falha. */
    fun describe(e: Exception): String {
        val text = e.message ?: e.javaClass.simpleName
        if (e is IllegalStateException && e.cause != null) return text
        val errors = text.lines().filter { it.startsWith("ERROR:") }.joinToString("\n")
        return errors.ifBlank { text }.takeLast(500)
    }

    fun reset() {
        cancelled = false
    }

    fun cancel() {
        cancelled = true
        YoutubeDL.getInstance().destroyProcessById("btx")
    }

    private fun checkCancelled() = check(!cancelled) { "Cancelado" }

    /** Endereço direto do áudio, para tocar enquanto carrega. Nada é salvo. */
    fun stream(context: Context, url: String, processId: String): Item {
        init(context)
        val request = YoutubeDLRequest(url)
        request.addOption("--no-playlist")
        // M4A por HTTPS toca direto no player do Android.
        request.addOption("-f", "bestaudio[ext=m4a][protocol=https]/bestaudio[protocol=https]/best[protocol=https][acodec!=none]")
        request.addOption("--dump-single-json")
        val json = JSONObject(YoutubeDL.getInstance().execute(request, processId).out)
        val address = json.optString("url")
        check(address.startsWith("https://")) { "Sem áudio para tocar direto" }
        return Item(address, json.optString("title"), 0.0)
    }

    /** Lê título e duração de um vídeo, sem baixar. */
    fun info(context: Context, url: String, processId: String = "btx"): Item {
        check(!Podcast.isAudio(url)) { "Arquivo de áudio direto" }
        init(context)
        if (processId == "btx") checkCancelled()
        val request = YoutubeDLRequest(url)
        request.addOption("--no-playlist")
        request.addOption("--skip-download")
        request.addOption("--dump-single-json")
        val json = JSONObject(YoutubeDL.getInstance().execute(request, processId).out)
        return Item(url, json.optString("title"), json.optDouble("duration", 0.0))
    }

    /** Lista os vídeos de uma playlist, sem baixar nada. */
    fun list(context: Context, url: String, processId: String = "btx"): Playlist {
        init(context)
        if (processId == "btx") checkCancelled()
        val request = YoutubeDLRequest(url)
        request.addOption("--yes-playlist")
        request.addOption("--flat-playlist")
        request.addOption("--dump-single-json")
        request.addOption("--playlist-end", MAX_ITEMS.toString())
        val json = JSONObject(YoutubeDL.getInstance().execute(request, processId).out)
        val entries = json.optJSONArray("entries") ?: error("O link não é de uma playlist")
        val items = (0 until entries.length())
            .mapNotNull { entries.optJSONObject(it) }
            .map { Item(it.optString("url"), it.optString("title"), it.optDouble("duration", 0.0)) }
            .filter { it.url.startsWith("https://") }
        check(items.isNotEmpty()) { "Nenhum vídeo encontrado na playlist" }
        return Playlist(json.optString("title").ifBlank { "Playlist baixada" }, items)
    }

    @Synchronized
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

    /** Arquivo de áudio publicado direto (podcasts): baixa como está, sem converter. */
    private fun direct(context: Context, url: String, onProgress: (Int) -> Unit): Saved {
        checkCancelled()
        val dir = File(context.cacheDir, "rip")
        dir.deleteRecursively()
        check(dir.mkdirs()) { "Não foi possível criar a pasta temporária" }
        try {
            val file = File(dir, Podcast.fileName(episodeTitle(context, url), url))
            val connection = Web.open(url)
            try {
                val total = connection.contentLengthLong
                var done = 0L
                var shown = -1
                connection.inputStream.use { input ->
                    file.outputStream().use { output ->
                        val buffer = ByteArray(65536)
                        while (true) {
                            checkCancelled()
                            val count = input.read(buffer)
                            if (count < 0) break
                            output.write(buffer, 0, count)
                            done += count
                            val percent = if (total > 0) (done * 100 / total).toInt().coerceIn(0, 100) else 0
                            if (percent != shown) {
                                shown = percent
                                onProgress(percent)
                            }
                        }
                    }
                }
                check(done > 0 && (total <= 0 || done == total)) { "O download veio incompleto" }
            } finally {
                connection.disconnect()
            }
            val size = file.length()
            return Saved(save(context, file), file.name, size)
        } finally {
            dir.deleteRecursively()
        }
    }

    private fun episodes(context: Context) = context.getSharedPreferences("episodes", Context.MODE_PRIVATE)

    fun rememberEpisode(context: Context, url: String, title: String) =
        episodes(context).edit().putString(url, title).apply()

    private fun episodeTitle(context: Context, url: String) = episodes(context).getString(url, "").orEmpty()

    fun download(context: Context, url: String, onProgress: (Int) -> Unit): Saved {
        if (Podcast.isAudio(url)) return direct(context, url, onProgress)
        init(context)
        checkCancelled()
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
            checkCancelled()
            val size = mp3.length()
            return Saved(save(context, mp3), mp3.name, size)
        } finally {
            dir.deleteRecursively()
        }
    }

    private fun save(context: Context, file: File): Long {
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, file.name)
            put(
                MediaStore.MediaColumns.MIME_TYPE, when (file.extension.lowercase()) {
                    "m4a" -> "audio/mp4"
                    "aac" -> "audio/aac"
                    "ogg", "opus" -> "audio/ogg"
                    "wav" -> "audio/x-wav"
                    "flac" -> "audio/flac"
                    else -> "audio/mpeg"
                }
            )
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
        return ContentUris.parseId(uri)
    }
}
