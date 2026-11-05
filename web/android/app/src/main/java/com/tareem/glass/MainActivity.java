package com.tareem.glass;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // تسجيل إضافة الطباعة الأصلية قبل تهيئة الجسر
        registerPlugin(PrintPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
