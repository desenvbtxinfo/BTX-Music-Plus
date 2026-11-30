package com.btx.music

import org.xml.sax.Attributes
import org.xml.sax.helpers.DefaultHandler
import java.io.InputStream
import java.net.URLDecoder
import javax.xml.parsers.SAXParserFactory

/** Leitura de feeds de podcast e de páginas de episódio. Sem nada do Android, para poder testar. */
object Podcast {
    class Episode(val title: String, val url: String, val date: String = "", val duration: String = "")

    private val AUDIO = Regex("""^https?://[^?#]+\.(mp3|m4a|aac|ogg|opus|wav|flac)([?#].*)?$""", RegexOption.IGNORE_CASE)
    private class Enough : RuntimeException()

    fun isAudio(url: String) = AUDIO.matches(url)

    fun secure(url: String) = url.replaceFirst(Regex("^http:", RegexOption.IGNORE_CASE), "https:")

    /** Episódios na ordem do feed. Itens sem áudio são ignorados. */
    fun feed(input: InputStream, max: Int = 3000): List<Episode> {
        val episodes = mutableListOf<Episode>()
        val handler = object : DefaultHandler() {
            var inItem = false
            val text = StringBuilder()
            var title = ""
            var url = ""
            var date = ""
            var duration = ""

            private fun tag(local: String?, qualified: String?) =
                if (qualified.isNullOrEmpty()) local.orEmpty() else qualified

            override fun startElement(uri: String?, local: String?, qualified: String?, attributes: Attributes) {
                text.setLength(0)
                when (tag(local, qualified)) {
                    "item" -> {
                        inItem = true
                        title = ""; url = ""; date = ""; duration = ""
                    }
                    "enclosure" -> if (inItem && url.isEmpty()) url = attributes.getValue("url").orEmpty().trim()
                }
            }

            override fun characters(chars: CharArray, start: Int, length: Int) {
                if (inItem && text.length < 2000) text.append(chars, start, length)
            }

            override fun endElement(uri: String?, local: String?, qualified: String?) {
                if (!inItem) return
                val value = text.toString().trim()
                when (tag(local, qualified)) {
                    "title" -> if (title.isEmpty()) title = value
                    "pubDate" -> date = value
                    "itunes:duration", "duration" -> duration = value
                    "item" -> {
                        inItem = false
                        if (url.startsWith("http")) {
                            episodes.add(Episode(title.ifEmpty { "Episódio" }, secure(url), date, duration))
                            if (episodes.size >= max) throw Enough()
                        }
                    }
                }
                text.setLength(0)
            }
        }
        try {
            SAXParserFactory.newInstance().newSAXParser().parse(input, handler)
        } catch (e: Enough) {
            // Limite alcançado.
        }
        return episodes
    }

    private val DOWNLOAD = Regex("""api/download\?file=(https://[^"'<>\s\\&]+?\.mp3)""", RegexOption.IGNORE_CASE)
    private val JOVEM_NERD = Regex("""https://nerdcast\.jovemnerd\.com\.br/[^"'<>\s\\&?]+?\.mp3""", RegexOption.IGNORE_CASE)

    /** Procura o MP3 que a página do episódio no Jovem Nerd oferece para baixar. */
    fun page(html: String): Episode? {
        val plain = html.replace("\\/", "/").replace("%3A", ":", true).replace("%2F", "/", true)
        val url = DOWNLOAD.find(plain)?.groupValues?.get(1) ?: JOVEM_NERD.find(plain)?.value ?: return null
        return Episode(pageTitle(html), url)
    }

    private fun pageTitle(html: String): String {
        val meta = Regex("""<meta[^>]*property=["']og:title["'][^>]*>""", RegexOption.IGNORE_CASE).find(html)?.value
        val raw = meta?.let { Regex("""content=(["'])(.*?)\1""").find(it)?.groupValues?.get(2) }
            ?: Regex("<title[^>]*>(.*?)</title>", RegexOption.IGNORE_CASE).find(html)?.groupValues?.get(1)
        return unescape(raw.orEmpty()).trim()
    }

    private fun unescape(text: String) = Regex("&(#x?[0-9a-fA-F]+|amp|quot|apos|lt|gt);").replace(text) {
        val code = it.groupValues[1]
        when {
            code == "amp" -> "&"
            code == "quot" -> "\""
            code == "apos" -> "'"
            code == "lt" -> "<"
            code == "gt" -> ">"
            code.startsWith("#x") -> code.drop(2).toIntOrNull(16)?.let { n -> String(Character.toChars(n)) } ?: it.value
            else -> code.drop(1).toIntOrNull()?.let { n -> String(Character.toChars(n)) } ?: it.value
        }
    }

    /** Nome de arquivo a partir do título; sem título, usa o nome que está no endereço. */
    fun fileName(title: String, url: String): String {
        val path = url.substringBefore('?').substringBefore('#')
        val extension = path.substringAfterLast('.').lowercase()
        val fallback = runCatching {
            URLDecoder.decode(path.substringAfterLast('/').substringBeforeLast('.'), "UTF-8")
        }.getOrDefault("episodio")
        val base = title.ifBlank { fallback }.replace(Regex("""[\\/:*?"<>|\p{Cntrl}]"""), " ")
            .replace(Regex("\\s+"), " ").trim().take(80).trim().ifEmpty { "episodio" }
        return "$base.$extension"
    }
}
