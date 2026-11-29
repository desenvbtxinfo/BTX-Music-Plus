package com.btx.music

import android.content.ContentUris
import android.content.Context
import android.net.Uri
import android.provider.MediaStore
import org.json.JSONObject
import java.text.Normalizer
import kotlin.math.abs

/** Descobre se um vídeo já foi baixado, para não repetir. */
object Library {
    private val AUDIO = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI

    /** Identificador do vídeo: os vários formatos de link do YouTube viram o mesmo. */
    fun key(url: String): String {
        val uri = Uri.parse(url)
        val host = uri.host.orEmpty().removePrefix("www.").removePrefix("m.").removePrefix("music.")
        val parts = uri.pathSegments
        val id = when (host) {
            "youtu.be" -> parts.firstOrNull()
            "youtube.com" -> uri.getQueryParameter("v")
                ?: parts.getOrNull(1)?.takeIf { parts[0] in listOf("shorts", "live", "embed") }
            else -> null
        }
        return if (id != null) "yt:$id" else url
    }

    private fun records(context: Context) = context.getSharedPreferences("downloads", Context.MODE_PRIVATE)

    fun remember(context: Context, key: String, id: Long, name: String) =
        records(context).edit().putString(key, "$id|$name").apply()

    /** Procura no registro do app. Só vale se o arquivo ainda existir. */
    fun recorded(context: Context, key: String): Downloader.Saved? {
        val value = records(context).getString(key, null) ?: return null
        // Arquivo apagado para liberar espaço: a música continua na biblioteca pelo link.
        if (value.startsWith("free|")) {
            return Downloader.Saved(0, "só o link guardado", freed = value.substringAfter('|'))
        }
        val id = value.substringBefore('|').toLongOrNull() ?: return null
        val name = value.substringAfter('|')
        context.contentResolver.query(
            ContentUris.withAppendedId(AUDIO, id), arrayOf("_display_name"), null, null, null
        )?.use { c ->
            if (c.moveToFirst() && c.getString(0) == name) return Downloader.Saved(id, name)
        }
        records(context).edit().remove(key).apply()
        return null
    }

    fun forget(context: Context, url: String) = records(context).edit().remove(key(url)).apply()

    /** Links conhecidos, por número do arquivo no Android. */
    fun links(context: Context): String {
        val result = JSONObject()
        for ((key, value) in records(context).all) {
            val text = value as? String ?: continue
            if (text.startsWith("free|")) continue
            val url = if (key.startsWith("yt:")) "https://www.youtube.com/watch?v=" + key.substring(3) else key
            result.put(
                text.substringBefore('|'),
                JSONObject().put("url", url).put("name", text.substringAfter('|'))
            )
        }
        return result.toString()
    }

    /** Apaga o MP3 e guarda o link. Só apaga se o nome ainda for o mesmo. */
    fun free(context: Context, trackId: String, mediaId: Long, name: String, url: String): Boolean = try {
        val uri = ContentUris.withAppendedId(AUDIO, mediaId)
        val same = context.contentResolver.query(uri, arrayOf("_display_name"), null, null, null)
            ?.use { it.moveToFirst() && it.getString(0) == name } == true
        val deleted = same && context.contentResolver.delete(uri, null, null) > 0
        if (deleted) records(context).edit().putString(key(url), "free|$trackId").apply()
        deleted
    } catch (e: SecurityException) {
        // Arquivo criado por outra instalação: o Android não deixa apagar sem confirmação.
        false
    }

    private fun simple(text: String) = Normalizer.normalize(text, Normalizer.Form.NFKC)
        .lowercase().filter { it.isLetterOrDigit() }

    /** Arquivos sem registro (versões anteriores): exige mesmo nome e duração parecida. */
    fun similar(context: Context, title: String, seconds: Double): Downloader.Saved? {
        val wanted = simple(title)
        if (wanted.isEmpty() || seconds <= 0) return null
        val columns = arrayOf("_id", "_display_name", "title", "duration")
        context.contentResolver.query(AUDIO, columns, "relative_path = ?", arrayOf("Music/BTX/"), null)
            ?.use { c ->
                while (c.moveToNext()) {
                    val name = c.getString(1) ?: continue
                    if (abs(c.getLong(3) / 1000.0 - seconds) > 3) continue
                    val stem = simple(name.substringBeforeLast('.'))
                    // Nomes longos são cortados ao salvar, por isso vale o começo.
                    if (simple(c.getString(2).orEmpty()) == wanted || stem == wanted ||
                        (stem.length >= 50 && wanted.startsWith(stem))
                    ) return Downloader.Saved(c.getLong(0), name)
                }
            }
        return null
    }
}
