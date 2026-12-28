package com.swoopdive.app.glint;

import android.Manifest;
import android.accessibilityservice.AccessibilityServiceInfo;
import android.app.Activity;
import android.app.Instrumentation;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.accessibility.AccessibilityManager;
import android.widget.TextView;
import java.util.concurrent.atomic.AtomicBoolean;

/** Separate test APK. Read the actual first-run screen without tapping, granting or starting a job. */
public final class GlintSmoke extends Instrumentation {
    private static final String APP = "org.glintmotionlab.hybrid.debug";
    private static final String BRAND = "Glint Motion Lab Dev";
    private static final String MAIN = "com.swoopdive.app.MainActivity";

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        start();
    }

    private static boolean has(View view, String text, boolean button) {
        if (!view.isShown()) return false;
        if (view instanceof TextView && text.contentEquals(((TextView) view).getText())
                && (!button || (view.isEnabled() && view.isClickable()))) return true;
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int i = 0; i < group.getChildCount(); ++i)
                if (has(group.getChildAt(i), text, button)) return true;
        }
        return false;
    }

    private static void requireDenied(Context context) {
        if (!APP.equals(context.getPackageName())) throw new AssertionError("wrong app");
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_DENIED
                || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_DENIED)
            throw new AssertionError("unexpected runtime grant");
        AccessibilityManager manager = context.getSystemService(AccessibilityManager.class);
        for (AccessibilityServiceInfo service :
                manager.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)) {
            if (APP.equals(service.getResolveInfo().serviceInfo.packageName))
                throw new AssertionError("accessibility enabled");
        }
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        try {
            Context context = getTargetContext();
            requireDenied(context);
            Activity page = startActivitySync(Intent.makeMainActivity(new ComponentName(APP, MAIN))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            waitForIdleSync();
            AtomicBoolean ok = new AtomicBoolean();
            runOnMainSync(() -> {
                View view = page.getWindow().getDecorView();
                ok.set(!page.isFinishing() && MAIN.equals(page.getClass().getName())
                        && view.isAttachedToWindow() && view.getWidth() > 0
                        && has(view, BRAND, false) && has(view, "What it needs, and why", false)
                        && has(view, "I agree", true) && has(view, "Not now", true));
            });
            if (!ok.get()) throw new AssertionError("first-run screen missing");
            requireDenied(context);
            result.putString("glint", "PASS");
            finish(Activity.RESULT_OK, result);
        } catch (Throwable error) {
            result.putString("glint", "FAIL");
            result.putString("reason", error.getClass().getSimpleName());
            finish(Activity.RESULT_CANCELED, result);
        }
    }
}
