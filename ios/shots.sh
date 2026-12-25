# More pictures for the simulator run (.github/workflows/ios.yml): the home screen
# widgets' faces, drawn by a debug build of the app (ios/App/WidgetShots.swift).
xcrun simctl terminate "$ID" com.matisseduffield.sidekick || true
xcrun simctl launch "$ID" com.matisseduffield.sidekick -widgetShots
sleep 8
cp "$(xcrun simctl get_app_container "$ID" com.matisseduffield.sidekick data)"/Documents/widget-*.png shots/ || true
# The price alert's rule and words, tried on a made-up answer (ios/App/Prices.swift).
xcrun simctl terminate "$ID" com.matisseduffield.sidekick || true
xcrun simctl launch "$ID" com.matisseduffield.sidekick -priceCheck
sleep 12
grep "prices: " "$(xcrun simctl get_app_container "$ID" com.matisseduffield.sidekick data)/Documents/page.log"
grep -q "prices: rule ok" "$(xcrun simctl get_app_container "$ID" com.matisseduffield.sidekick data)/Documents/page.log" || { echo "The price alert's rule is wrong."; exit 1; }
