package com.codit.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;

/**
 * Mantém o ícone padrão do launcher (`LauncherDefault`).
 *
 * O tema natalino saiu: o alias `LauncherChristmas` continua declarado no
 * AndroidManifest só para quem já o tinha ativo, porque remover um alias
 * habilitado deixaria o app sem ícone até ele ser aberto de novo. Esta classe
 * devolve o ícone padrão e desliga o alias antigo. Pode ser removido numa versão futura.
 */
final class LauncherIconSwitcher {

    private static final String ALIAS_DEFAULT = "com.codit.app.LauncherDefault";
    private static final String ALIAS_CHRISTMAS = "com.codit.app.LauncherChristmas";

    private LauncherIconSwitcher() {}

    static void applyPending(Context context) {
        String packageName = context.getPackageName();
        ComponentName defaultAlias = new ComponentName(packageName, ALIAS_DEFAULT);
        ComponentName christmasAlias = new ComponentName(packageName, ALIAS_CHRISTMAS);
        PackageManager pm = context.getPackageManager();
        try {
            if (isEnabled(pm, defaultAlias, true) && !isEnabled(pm, christmasAlias, false)) {
                return;
            }
            // Habilita o padrão antes de desabilitar o outro: nunca fica sem ícone.
            pm.setComponentEnabledSetting(
                defaultAlias, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
            pm.setComponentEnabledSetting(
                christmasAlias, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
        } catch (RuntimeException ignored) {
            // Launcher sem suporte: mantém o ícone atual.
        }
    }

    private static boolean isEnabled(PackageManager pm, ComponentName component, boolean manifestDefault) {
        int state = pm.getComponentEnabledSetting(component);
        if (state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT) {
            return manifestDefault;
        }
        return state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }
}
