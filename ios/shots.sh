# More pictures for the simulator run (.github/workflows/ios.yml): the home screen
# widgets' faces, drawn by a debug build of the app (ios/App/WidgetShots.swift).
xcrun simctl terminate "$ID" com.matisseduffield.armband || true
xcrun simctl launch "$ID" com.matisseduffield.armband -widgetShots
sleep 8
cp "$(xcrun simctl get_app_container "$ID" com.matisseduffield.armband data)"/Documents/widget-*.png shots/ || true
