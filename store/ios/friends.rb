# TestFlight for the outside group "Friends". friends-look prints the newest builds and how far
# each has got with outside testers. friends gives the group the build named in BUILD and sends it
# for Apple's beta review; TestFlight tells the testers once it passes. Run by hand (ios-listing).
# This log is public: it says how many testers there are, never who.
require 'spaceship'

Spaceship::ConnectAPI.token = Spaceship::ConnectAPI::Token.create(
  key_id: ENV.fetch('KEY_ID'), issuer_id: ENV.fetch('ISSUER'), key: ENV.fetch('KEY')
)
app = Spaceship::ConnectAPI::App.find(ENV.fetch('BUNDLE'))
abort "No app with bundle id #{ENV['BUNDLE']}" unless app
group = app.get_beta_groups.find { |g| !g.is_internal_group && g.name == 'Friends' }
abort 'No outside group called Friends.' unless group
puts "Group: #{group.name}, #{Spaceship::ConnectAPI::BetaTester.all(filter: { betaGroups: group.id }).size} testers"

builds = lambda do
  app.get_builds(sort: '-uploadedDate', limit: 12, includes: 'preReleaseVersion,buildBetaDetail').first(12)
end
show = ->(b) { puts "  #{b.app_version} (#{b.version})  #{b.processing_state}  outside: #{b.build_beta_detail&.external_build_state}" }

if ENV['STEP'] == 'send'
  build = builds.call.find { |b| b.version == ENV.fetch('BUILD') }
  abort "No build #{ENV['BUILD'].inspect} among the newest twelve." unless build
  state = build.build_beta_detail.external_build_state
  if state == 'READY_FOR_BETA_SUBMISSION'
    notes = File.read(File.join(__dir__, 'metadata/en-AU/release_notes.txt')).strip
    words = build.get_beta_build_localizations.find { |l| l.locale == 'en-AU' }
    if words
      Spaceship::ConnectAPI.patch_beta_build_localizations(localization_id: words.id, attributes: { whatsNew: notes })
    else
      Spaceship::ConnectAPI.post_beta_build_localizations(build_id: build.id, attributes: { locale: 'en-AU', whatsNew: notes })
    end
    Spaceship::ConnectAPI.patch_build_beta_details(build_beta_details_id: build.build_beta_detail.id, attributes: { autoNotifyEnabled: true })
    build.add_beta_groups(beta_groups: [group])
    build.post_beta_app_review_submission
    puts "Sent #{build.app_version} (#{build.version}) for beta review."
  else
    puts "Nothing sent: #{build.app_version} (#{build.version}) is #{state}."
  end
end

puts 'Builds:'
builds.call.each(&show)
