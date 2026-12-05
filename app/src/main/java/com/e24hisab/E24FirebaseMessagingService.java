package com.e24hisab;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class E24FirebaseMessagingService extends FirebaseMessagingService {
    private static final String CHANNEL_ID = "e24_general";
    private static final String IMAGE_HOST = "e24-hisab-admin.ah0788767.workers.dev";

    @Override
    public void onNewToken(String token) {
        super.onNewToken(token);
        getSharedPreferences("e24_push", MODE_PRIVATE)
            .edit().putString("fcm_token", token).apply();
    }

    @Override
    public void onMessageReceived(RemoteMessage message) {
        super.onMessageReceived(message);
        String title = message.getNotification() != null
            ? message.getNotification().getTitle() : message.getData().get("title");
        String body = message.getNotification() != null
            ? message.getNotification().getBody() : message.getData().get("body");
        String imageUrl = message.getData().get("imageUrl");
        if ((imageUrl == null || imageUrl.isEmpty()) && message.getNotification() != null &&
            message.getNotification().getImageUrl() != null) {
            imageUrl = message.getNotification().getImageUrl().toString();
        }
        if (title == null || title.trim().isEmpty()) title = "E24 Hisab";
        if (body == null) body = "";

        ensureNotificationChannel(this);
        Intent openApp = new Intent(this, MainActivity.class);
        String targetPage = message.getData().get("targetPage");
        openApp.putExtra("e24_push_title", title);
        openApp.putExtra("e24_push_body", body);
        if (imageUrl != null) openApp.putExtra("e24_push_image_url", imageUrl);
        if (targetPage != null && targetPage.matches("[0-9]{1,2}")) {
            try {
                int pageNumber = Integer.parseInt(targetPage);
                if (pageNumber >= 1 && pageNumber <= 20) openApp.putExtra("e24_target_page", targetPage);
            } catch (Exception ignored) { }
        }
        openApp.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            this, 0, openApp,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent);

        Bitmap picture = downloadNotificationImage(imageUrl);
        if (picture != null) {
            builder.setLargeIcon(picture);
            builder.setStyle(new NotificationCompat.BigPictureStyle()
                .bigPicture(picture)
                .bigLargeIcon((Bitmap) null)
                .setSummaryText(body));
        }
        android.app.Notification notification = builder.build();
        NotificationManagerCompat.from(this).notify(
            (int) (System.currentTimeMillis() & 0x7fffffff), notification
        );
    }

    private Bitmap downloadNotificationImage(String imageUrl) {
        if (imageUrl == null || imageUrl.trim().isEmpty()) return null;
        HttpURLConnection connection = null;
        try {
            URL url = new URL(imageUrl);
            if (!"https".equalsIgnoreCase(url.getProtocol()) ||
                !IMAGE_HOST.equalsIgnoreCase(url.getHost()) ||
                !url.getPath().matches("/push/image/[0-9a-fA-F-]{36}")) return null;
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(5000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("GET");
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) return null;
            String type = connection.getContentType();
            if (type == null || !(type.startsWith("image/jpeg") ||
                type.startsWith("image/png") || type.startsWith("image/webp"))) return null;
            int length = connection.getContentLength();
            if (length > 400 * 1024) return null;
            try (InputStream input = connection.getInputStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int total = 0, count;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (total > 400 * 1024) return null;
                    output.write(buffer, 0, count);
                }
                byte[] bytes = output.toByteArray();
                return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            }
        } catch (Exception error) {
            android.util.Log.w("E24Push", "Notification image download failed", error);
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    public static void ensureNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "E24 Hisab Notifications", NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Important updates and announcements from E24 Hisab");
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) manager.createNotificationChannel(channel);
        }
    }
}
