package com.btx.music

import org.json.JSONArray
import org.json.JSONObject
import org.xml.sax.Attributes
import org.xml.sax.helpers.DefaultHandler
import java.io.InputStream
import java.net.URLDecoder
import javax.xml.parsers.SAXParserFactory

/** Leitura de feeds de podcast e de páginas de episódio. Sem nada do Android, para poder testar. */
object Podcast {
    class Episode(
        val title: String,
        val url: String,
        val date: String = "",
        val duration: String = "",
        /** Quem participa. No catálogo do Jovem Nerd vem do site; no feed é tirado da descrição. */
        val people: List<String> = emptyList(),
        /** Temas. No catálogo do Jovem Nerd vêm do site; no feed são deduzidos do título. */
        val themes: List<String> = emptyList(),
        /** Programa dentro do catálogo: NerdCast, Caneca de Mamicas, NerdTech… */
        val show: String = "",
        /** Página do episódio no site. */
        val page: String = "",
        /** Marcado pelo Jovem Nerd como "Mais populares". */
        val popular: Boolean = false,
    )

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
            var description = ""

            private fun tag(local: String?, qualified: String?) =
                if (qualified.isNullOrEmpty()) local.orEmpty() else qualified

            override fun startElement(uri: String?, local: String?, qualified: String?, attributes: Attributes) {
                text.setLength(0)
                when (tag(local, qualified)) {
                    "item" -> {
                        inItem = true
                        title = ""; url = ""; date = ""; duration = ""; description = ""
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
                    "description", "itunes:summary" -> if (description.isEmpty()) description = value
                    "item" -> {
                        inItem = false
                        if (url.startsWith("http")) {
                            val name = title.ifEmpty { "Episódio" }
                            val plain = stripTags(description)
                            episodes.add(
                                Episode(name, secure(url), date, duration, people(plain), themes(name))
                            )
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

    private val INTRO = Regex(
        """\bNest[ea]\s+(?:nerdcast|epis[oó]dio|programa|podcast|edi[cç][aã]o)[^,.!?\n]{0,40},\s*((?:[^.!?:;\n]|(?<=\b(?:Sr|Sra|Dr|Dra))\.)+)""",
        RegexOption.IGNORE_CASE
    )
    private val CONNECTORS = setOf("de", "da", "do", "das", "dos", "di", "von", "van", "del")

    private fun nameLike(word: String) = word.firstOrNull()?.let { it.isUpperCase() || it.isDigit() } == true

    /**
     * Nomes citados em "Neste NerdCast, A, B e C conversam sobre…", como o Jovem Nerd escreve nas descrições.
     * Palavras como "o convidado especial" antes do nome são puladas.
     */
    fun people(description: String): List<String> {
        val list = INTRO.find(description)?.groupValues?.get(1) ?: return emptyList()
        val names = mutableListOf<String>()
        for (part in list.split(Regex(""",\s*|\s+e\s+"""))) {
            val words = part.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
            val start = words.indexOfFirst(::nameLike)
            if (start < 0) break
            val name = mutableListOf<String>()
            var i = start
            while (i < words.size && name.size < 5 && (nameLike(words[i]) || (name.isNotEmpty() && words[i] in CONNECTORS))) {
                name.add(words[i]); i++
            }
            while (name.isNotEmpty() && name.last() in CONNECTORS) name.removeAt(name.size - 1)
            if (name.isNotEmpty()) names.add(name.joinToString(" ").trimEnd(','))
            if (i < words.size) break // O resto já é o assunto ("… e Azaghal relembram…").
        }
        return names.distinct()
    }

    private val THEMES = linkedMapOf(
        "Cinema" to listOf("filme", "cinema", "oscar", "hollywood", "trilogia"),
        "Séries" to listOf("serie", "seriado", "temporada", "netflix", "hbo"),
        "Games" to listOf("game", "videogame", "jogo", "nintendo", "playstation", "xbox", "zelda", "mario"),
        "Quadrinhos" to listOf("quadrinho*", "hq", "marvel", "dc comics", "manga", "gibi", "x-men", "batman", "superman"),
        "Animação" to listOf("anime", "animacao", "desenho", "pixar", "disney"),
        "Ciências" to listOf("ciencia", "cientific*", "fisica", "quimica", "biologia", "astronom*", "espaco", "universo", "evolucao"),
        "História" to listOf("historia", "guerra", "imperio", "medieval", "idade media", "roma", "egito", "nazis*"),
        "Tecnologia" to listOf("tecnologia", "internet", "computador", "inteligencia artificial", "robo", "celular"),
        "RPG" to listOf("rpg", "dungeons", "d&d"),
        "Música" to listOf("musica", "banda", "rock", "metal", "album"),
        "Literatura" to listOf("livro", "literatura", "tolkien", "senhor dos aneis"),
        "Esportes" to listOf("futebol", "esporte", "copa", "olimpiad*", "f1", "formula 1"),
        "Nostalgia" to listOf("anos 80", "anos 90", "nostalgia", "infancia", "antigamente"),
        "Terror" to listOf("terror", "horror", "zumbi", "assombra*"),
        "Ficção científica" to listOf("star wars", "star trek", "alien", "ficcao cientifica", "sci-fi", "duna"),
    )

    private fun plainLower(text: String) =
        java.text.Normalizer.normalize(text, java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase()

    /** Temas deduzidos do título por palavras-chave ("Rocky" não conta como rock). É uma aproximação, usada quando o site não informa. */
    fun themes(title: String): List<String> {
        val text = plainLower(title)
        return THEMES.filter { (_, words) ->
            words.any {
                // "*" no fim aceita qualquer final (astronom* → astronomia); sem ele, só a palavra ou o plural.
                val end = if (it.endsWith('*')) "" else """(e?s)?(?![\p{L}\d])"""
                Regex("""(?<![\p{L}\d])${Regex.escape(it.removeSuffix("*"))}$end""").containsMatchIn(text)
            }
        }.keys.toList()
    }

    private fun stripTags(html: String) = unescape(html.replace(Regex("<[^>]+>"), " ")).replace(Regex("[ \\t]+"), " ")

    /**
     * Uma página da lista completa de episódios do site do Jovem Nerd
     * (jovemnerd.com.br/wp-json/jovemnerd/v1/nerdcasts). Traz convidados e temas informados pelo próprio site.
     */
    fun catalog(json: String) = catalog(JSONArray(json))

    fun catalog(array: JSONArray): List<Episode> {
        val episodes = mutableListOf<Episode>()
        for (n in 0 until array.length()) {
            val o = array.optJSONObject(n) ?: continue
            val audio = listOf("audio_high", "audio_medium", "audio_low").map { str(o, it) }
                .firstOrNull { it.startsWith("http") } ?: continue
            val show = unescape(str(o, "product_name"))
            val number = str(o, "episode")
            val name = unescape(str(o, "title")).ifEmpty { "Episódio" }
            val title = when {
                show.isEmpty() -> name
                Regex("""^\d+(\.\d+)?[a-zA-Z]?$""").matches(number) -> "$show $number - $name"
                else -> "$show - $name"
            }
            val subjects = when (val s = o.opt("subject")) {
                is JSONArray -> (0 until s.length()).map { s.optString(it) }
                is String -> s.split(',')
                else -> emptyList()
            }.map { unescape(it).trim() }.filter { it.isNotEmpty() }
            val popular = subjects.any { it.equals("MAIS POPULARES", true) }
            val guests = o.optJSONArray("guests")?.let { g ->
                (0 until g.length()).map { i ->
                    val item = g.opt(i)
                    if (item is JSONObject) str(item, "name") else item?.toString().orEmpty()
                }
            }.orEmpty().map { unescape(it).trim() }.filter { it.isNotEmpty() && it != "null" }.distinct()
            episodes.add(
                Episode(
                    title, secure(audio),
                    str(o, "published_at").ifEmpty { str(o, "pub_date") }.replace(' ', 'T'),
                    str(o, "duration"), guests,
                    subjects.filterNot { it.equals("MAIS POPULARES", true) }.distinct(),
                    show, str(o, "url"), popular
                )
            )
        }
        return episodes
    }

    private fun str(o: JSONObject, key: String) = if (o.isNull(key)) "" else o.opt(key).toString().trim()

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
