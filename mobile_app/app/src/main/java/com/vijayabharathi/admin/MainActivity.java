package com.vijayabharathi.admin;

import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatDelegate;
import androidx.core.content.FileProvider;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

public class MainActivity extends BridgeActivity {
    private boolean downloaderAttached = false;
    private final AndroidDownloader androidDownloader = new AndroidDownloader();

    @Override
    public void onCreate(Bundle savedInstanceState) {
        AppCompatDelegate.setDefaultNightMode(AppCompatDelegate.MODE_NIGHT_NO);
        super.onCreate(savedInstanceState);
        attachWebViewDownloader();
    }

    @Override
    public void onStart() {
        super.onStart();
        attachWebViewDownloader();
    }

    private void attachWebViewDownloader() {
        if (downloaderAttached || getBridge() == null) {
            return;
        }
        WebView webView = getBridge().getWebView();
        if (webView == null) {
            return;
        }
        downloaderAttached = true;

        webView.addJavascriptInterface(androidDownloader, "AndroidDownloader");
        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(
                String url,
                String userAgent,
                String contentDisposition,
                String mimeType,
                long contentLength
            ) {
                if (url == null || url.trim().isEmpty()) {
                    return;
                }
                if (url.startsWith("data:") && url.contains(";base64,")) {
                    String safeMime = (mimeType != null && !mimeType.trim().isEmpty())
                        ? mimeType.trim()
                        : extractDataUrlMime(url);
                    String guessedName = URLUtil.guessFileName(url, contentDisposition, safeMime);
                    androidDownloader.saveBase64File(url, guessedName, safeMime);
                    return;
                }
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    String safeMime = (mimeType != null && !mimeType.trim().isEmpty())
                        ? mimeType.trim()
                        : "application/octet-stream";
                    String guessedName = URLUtil.guessFileName(url, contentDisposition, safeMime);
                    try {
                        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                        req.setMimeType(safeMime);
                        String cookies = CookieManager.getInstance().getCookie(url);
                        if (cookies != null && !cookies.isEmpty()) {
                            req.addRequestHeader("Cookie", cookies);
                        }
                        if (userAgent != null && !userAgent.isEmpty()) {
                            req.addRequestHeader("User-Agent", userAgent);
                        }
                        req.setTitle(guessedName);
                        req.setDescription("Downloading from Vijaya Bharathi ERP");
                        req.setNotificationVisibility(
                            DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                        );
                        req.setDestinationInExternalPublicDir(
                            Environment.DIRECTORY_DOWNLOADS,
                            guessedName
                        );
                        DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                        if (dm != null) {
                            dm.enqueue(req);
                            showToast("Downloading to Downloads: " + guessedName);
                            return;
                        }
                    } catch (Exception ignored) {
                        // Fall through to external viewer intent
                    }
                    try {
                        Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(viewIntent);
                    } catch (Exception ignored) {
                        showToast("Unable to start download.");
                    }
                }
            }
        });
    }

    private static String extractDataUrlMime(String dataUrl) {
        int semi = dataUrl.indexOf(';');
        if (dataUrl.startsWith("data:") && semi > 5) {
            return dataUrl.substring(5, semi).trim();
        }
        return "application/octet-stream";
    }

    private void showToast(final String message) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show();
            }
        });
    }

    public class AndroidDownloader {
        @JavascriptInterface
        public void saveBase64File(String base64Data, String fileName, String mimeType) {
            final String safeName = sanitizeFileName(fileName);
            final String safeMime = (mimeType != null && !mimeType.trim().isEmpty())
                ? mimeType.trim()
                : "application/octet-stream";

            try {
                String cleanBase64 = base64Data == null ? "" : base64Data.trim();
                int commaIdx = cleanBase64.indexOf(',');
                if (cleanBase64.startsWith("data:") && commaIdx >= 0) {
                    cleanBase64 = cleanBase64.substring(commaIdx + 1);
                }
                byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);

                final Uri savedUri;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, safeMime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);

                    ContentResolver resolver = getContentResolver();
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        throw new IOException("Could not create Downloads file.");
                    }
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) {
                            throw new IOException("Could not open Downloads stream.");
                        }
                        out.write(bytes);
                        out.flush();
                    }
                    savedUri = uri;
                } else {
                    File downloadsDir = Environment.getExternalStoragePublicDirectory(
                        Environment.DIRECTORY_DOWNLOADS
                    );
                    if (!downloadsDir.exists()) {
                        downloadsDir.mkdirs();
                    }
                    File outFile = new File(downloadsDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    if (dm != null) {
                        dm.addCompletedDownload(
                            safeName,
                            "Saved from Vijaya Bharathi ERP",
                            true,
                            safeMime,
                            outFile.getAbsolutePath(),
                            bytes.length,
                            true
                        );
                    }
                    savedUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        outFile
                    );
                }

                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        Toast.makeText(
                            MainActivity.this,
                            "Saved to Downloads: " + safeName,
                            Toast.LENGTH_LONG
                        ).show();
                        try {
                            Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                            viewIntent.setDataAndType(savedUri, safeMime);
                            viewIntent.addFlags(
                                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK
                            );
                            Intent chooser = Intent.createChooser(viewIntent, "Open " + safeName);
                            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(chooser);
                        } catch (Exception ignored) {
                            // No compatible viewer installed; file is already saved in Downloads.
                        }
                    }
                });
            } catch (final Exception e) {
                showToast("Download failed: " + (e.getMessage() != null ? e.getMessage() : "Error"));
            }
        }

        @JavascriptInterface
        public void sharePdfToWhatsApp(String base64Data, String fileName, String phone, String caption) {
            final String safeName = sanitizeFileName(fileName);
            final String safeCaption = (caption != null && !caption.trim().isEmpty())
                ? caption.trim()
                : "Check your student marks";
            final String cleanPhone = phone != null ? phone.replaceAll("\\D+", "") : "";

            try {
                String cleanBase64 = base64Data == null ? "" : base64Data.trim();
                int commaIdx = cleanBase64.indexOf(',');
                if (cleanBase64.startsWith("data:") && commaIdx >= 0) {
                    cleanBase64 = cleanBase64.substring(commaIdx + 1);
                }
                byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);

                File outFile = new File(getCacheDir(), safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }

                final Uri uri = FileProvider.getUriForFile(
                    MainActivity.this,
                    getPackageName() + ".fileprovider",
                    outFile
                );

                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            Intent sendIntent = new Intent(Intent.ACTION_SEND);
                            sendIntent.setType("application/pdf");
                            sendIntent.putExtra(Intent.EXTRA_STREAM, uri);
                            sendIntent.putExtra(Intent.EXTRA_TEXT, safeCaption);
                            sendIntent.addFlags(
                                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK
                            );
                            sendIntent.setClipData(ClipData.newRawUri("Progress Card PDF", uri));

                            if (!cleanPhone.isEmpty()) {
                                sendIntent.putExtra("jid", cleanPhone + "@s.whatsapp.net");
                            }

                            String targetPackage = findInstalledWhatsAppPackage();
                            if (targetPackage != null) {
                                sendIntent.setPackage(targetPackage);
                                startActivity(sendIntent);
                                return;
                            }

                            Intent chooser = Intent.createChooser(sendIntent, "Send Progress Card PDF");
                            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(chooser);
                        } catch (Exception e) {
                            showToast("Unable to open WhatsApp: " + (e.getMessage() != null ? e.getMessage() : "Error"));
                        }
                    }
                });
            } catch (final Exception e) {
                showToast("PDF share failed: " + (e.getMessage() != null ? e.getMessage() : "Error"));
            }
        }

        private String findInstalledWhatsAppPackage() {
            PackageManager pm = getPackageManager();
            String[] candidates = new String[] { "com.whatsapp", "com.whatsapp.w4b" };
            for (String pkg : candidates) {
                try {
                    pm.getPackageInfo(pkg, 0);
                    return pkg;
                } catch (PackageManager.NameNotFoundException ignored) {
                    // Try next WhatsApp package
                }
            }
            return null;
        }

        private String sanitizeFileName(String raw) {
            if (raw == null || raw.trim().isEmpty()) {
                return "VBHS_Document.pdf";
            }
            String cleaned = raw.trim().replaceAll("[^A-Za-z0-9._-]+", "_");
            while (cleaned.startsWith(".")) {
                cleaned = cleaned.substring(1);
            }
            return cleaned.isEmpty() ? "VBHS_Document.pdf" : cleaned;
        }
    }
}
