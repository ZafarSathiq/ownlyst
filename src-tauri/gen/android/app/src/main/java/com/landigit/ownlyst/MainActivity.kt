package com.landigit.ownlyst

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File

private const val MAX_SHARED_FILE_BYTES = 40 * 1024 * 1024

class MainActivity : TauriActivity() {
  private var activeWebView: WebView? = null
  @Volatile
  private var pendingIncomingFileJson: String? = null

  private val backCallback = object : OnBackPressedCallback(false) {
    override fun handleOnBackPressed() {
      activeWebView?.post {
        activeWebView?.evaluateJavascript(
          "window.dispatchEvent(new CustomEvent('ownlyst:back'))",
          null,
        )
      }
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    onBackPressedDispatcher.addCallback(this, backCallback)
    captureIncomingIntent(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    if (captureIncomingIntent(intent)) {
      activeWebView?.post {
        activeWebView?.evaluateJavascript(
          "window.dispatchEvent(new CustomEvent('ownlyst:open-file'))",
          null,
        )
      }
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    activeWebView = webView
    webView.addJavascriptInterface(OwnlystAndroidBridge(this), "OwnlystAndroid")

    val content = findViewById<View>(android.R.id.content)
    if (content != null) {
      ViewCompat.setOnApplyWindowInsetsListener(content) { view, windowInsets ->
        val insets = windowInsets.getInsets(
          WindowInsetsCompat.Type.systemBars() or
            WindowInsetsCompat.Type.displayCutout() or
            WindowInsetsCompat.Type.ime(),
        )
        view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
        windowInsets
      }
      ViewCompat.requestApplyInsets(content)
    }
  }

  fun updateBackIntercept(enabled: Boolean) {
    runOnUiThread {
      backCallback.isEnabled = enabled
    }
  }

  fun takePendingIncomingFile(): String? {
    val payload = pendingIncomingFileJson
    pendingIncomingFileJson = null
    return payload
  }

  private fun captureIncomingIntent(incoming: Intent?): Boolean {
    if (incoming == null) return false
    val uri: Uri = when (incoming.action) {
      Intent.ACTION_VIEW -> incoming.data
      Intent.ACTION_SEND -> {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          incoming.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
          @Suppress("DEPRECATION")
          incoming.getParcelableExtra(Intent.EXTRA_STREAM)
        }
      }
      else -> null
    } ?: return false

    pendingIncomingFileJson = try {
      val mimeType = contentResolver.getType(uri) ?: incoming.type ?: "application/octet-stream"
      val name = resolveDisplayName(uri, mimeType)
      val bytes = readUriBytesLimited(uri, MAX_SHARED_FILE_BYTES)
      JSONObject()
        .put("name", name)
        .put("mimeType", mimeType)
        .put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP))
        .toString()
    } catch (ex: Exception) {
      JSONObject().put("error", ex.message ?: "Unable to read shared file.").toString()
    }
    return true
  }

  private fun resolveDisplayName(uri: Uri, mimeType: String): String {
    contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
      if (cursor.moveToFirst()) {
        val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
        if (index >= 0) {
          val candidate = cursor.getString(index)?.trim()
          if (!candidate.isNullOrEmpty()) return candidate
        }
      }
    }
    val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType) ?: "bin"
    return "shared-document.$ext"
  }

  private fun readUriBytesLimited(uri: Uri, maxBytes: Int): ByteArray {
    val stream = contentResolver.openInputStream(uri)
      ?: throw IllegalStateException("Cannot open shared file stream.")
    return stream.use { input ->
      val out = ByteArrayOutputStream()
      val buffer = ByteArray(16 * 1024)
      var total = 0
      while (true) {
        val read = input.read(buffer)
        if (read <= 0) break
        total += read
        if (total > maxBytes) {
          throw IllegalStateException("Shared file exceeds ${maxBytes / (1024 * 1024)} MB limit.")
        }
        out.write(buffer, 0, read)
      }
      out.toByteArray()
    }
  }
}

class OwnlystAndroidBridge(private val activity: MainActivity) {
  private fun sanitizeFileName(raw: String): String {
    val cleaned = raw.substringAfterLast('/').substringAfterLast('\\').trim()
    return if (cleaned.isEmpty()) "ownlyst-export.bin" else cleaned
  }

  private fun okJson(location: String? = null): String {
    val obj = JSONObject().put("ok", true)
    if (location != null) obj.put("location", location)
    return obj.toString()
  }

  private fun errorJson(message: String): String {
    return JSONObject().put("ok", false).put("error", message).toString()
  }

  @JavascriptInterface
  fun setBackIntercept(enabled: Boolean) {
    activity.updateBackIntercept(enabled)
  }

  @JavascriptInterface
  fun consumeIncomingFile(): String? {
    return activity.takePendingIncomingFile()
  }

  @JavascriptInterface
  fun copyText(text: String): String {
    return try {
      activity.runOnUiThread {
        val clipboard = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("Ownlyst", text))
      }
      okJson()
    } catch (ex: Exception) {
      errorJson(ex.message ?: "Clipboard copy failed.")
    }
  }

  @JavascriptInterface
  fun saveFile(fileName: String, mimeType: String, base64Data: String): String {
    return try {
      val safeName = sanitizeFileName(fileName)
      val bytes = Base64.decode(base64Data, Base64.DEFAULT)
      val location = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val resolver = activity.contentResolver
        val values = ContentValues().apply {
          put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
          put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
          put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Ownlyst")
          put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
          ?: return errorJson("Unable to create file in Downloads.")
        resolver.openOutputStream(uri)?.use { stream ->
          stream.write(bytes)
        } ?: return errorJson("Unable to write to Downloads.")
        values.clear()
        values.put(MediaStore.MediaColumns.IS_PENDING, 0)
        resolver.update(uri, values, null, null)
        "Downloads/Ownlyst/$safeName"
      } else {
        val dir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: activity.filesDir
        dir.mkdirs()
        val outFile = File(dir, safeName)
        outFile.writeBytes(bytes)
        outFile.absolutePath
      }
      activity.runOnUiThread {
        Toast.makeText(activity, "Saved to $location", Toast.LENGTH_SHORT).show()
      }
      okJson(location)
    } catch (ex: Exception) {
      errorJson(ex.message ?: "Save failed.")
    }
  }

  @JavascriptInterface
  fun shareFile(fileName: String, mimeType: String, base64Data: String): String {
    return try {
      val safeName = sanitizeFileName(fileName)
      val bytes = Base64.decode(base64Data, Base64.DEFAULT)
      val outFile = File(activity.cacheDir, safeName)
      outFile.writeBytes(bytes)
      val uri = FileProvider.getUriForFile(
        activity,
        "${activity.packageName}.fileprovider",
        outFile,
      )
      val shareIntent = Intent(Intent.ACTION_SEND).apply {
        type = mimeType
        putExtra(Intent.EXTRA_STREAM, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.runOnUiThread {
        activity.startActivity(Intent.createChooser(shareIntent, safeName))
      }
      okJson()
    } catch (ex: Exception) {
      errorJson(ex.message ?: "Share failed.")
    }
  }
}
