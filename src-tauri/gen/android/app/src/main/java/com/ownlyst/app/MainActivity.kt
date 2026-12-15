package com.ownlyst.app

import android.content.ContentValues
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.enableEdgeToEdge
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.io.File

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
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
}

private class OwnlystAndroidBridge(private val activity: MainActivity) {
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
