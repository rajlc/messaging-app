package expo.modules.callstate

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CallStateModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("React context not available")

  override fun definition() = ModuleDefinition {
    Name("CallState")

    // Turn the post-call "Add Order" notification on/off.
    Function("setEnabled") { enabled: Boolean ->
      CallStateReceiver.prefs(context).edit().putBoolean(CallStateReceiver.KEY_ENABLED, enabled).apply()
    }

    Function("isEnabled") {
      CallStateReceiver.prefs(context).getBoolean(CallStateReceiver.KEY_ENABLED, false)
    }
  }
}

