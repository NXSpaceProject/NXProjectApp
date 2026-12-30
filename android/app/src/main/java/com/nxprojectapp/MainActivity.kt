package com.nxprojectapp

import android.content.res.Configuration
import android.os.Bundle
import android.view.WindowManager
import androidx.core.view.WindowCompat
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  /** La pantalla no puede apagarse en medio de un ensayo: taparía el botón de abortar. */
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    tintNavigationBar(resources.configuration)
  }

  /**
   * El tema se elige en la app con Appearance.setColorScheme, que llega acá como cambio de modo
   * noche. React Native no toca los botones de navegación: sobre fondo claro quedarían blancos.
   */
  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    tintNavigationBar(newConfig)
  }

  private fun tintNavigationBar(config: Configuration) {
    val night = config.uiMode and Configuration.UI_MODE_NIGHT_MASK
    WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars =
        night != Configuration.UI_MODE_NIGHT_YES
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "NXProjectAPP"

  /**
   * Returns the instance of the [ReactActivityDelegate].
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName)
}
