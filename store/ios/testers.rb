# Internal TestFlight testing: makes the internal group "Team" (every build goes to it), puts the
# team's account holder in it, and prints the newest builds. Run by hand (ios-listing, mode testers).
# The invite goes to the account holder's email; it can be redeemed on any Apple Account.
require 'spaceship'

Spaceship::ConnectAPI.token = Spaceship::ConnectAPI::Token.create(
  key_id: ENV.fetch('KEY_ID'), issuer_id: ENV.fetch('ISSUER'), key: ENV.fetch('KEY')
)
app = Spaceship::ConnectAPI::App.find(ENV.fetch('BUNDLE'))
abort "No app with bundle id #{ENV['BUNDLE']}" unless app

group = app.get_beta_groups.find { |g| g.is_internal_group && g.name == 'Team' }
group ||= app.create_beta_group(group_name: 'Team', is_internal_group: true, public_link_enabled: false,
                                public_link_limit: 0, public_link_limit_enabled: false, has_access_to_all_builds: true)
puts "Group: #{group.name} (internal #{group.is_internal_group}, id #{group.id})"

holder = Spaceship::ConnectAPI::User.all.find { |u| (u.roles || []).include?('ACCOUNT_HOLDER') }
abort 'No account holder found.' unless holder
puts "Account holder: #{holder.first_name} #{holder.last_name} <#{holder.username}>"
begin
  Spaceship::ConnectAPI.post_beta_tester_assignment(beta_group_ids: [group.id],
    attributes: { email: holder.username, firstName: holder.first_name, lastName: holder.last_name })
  puts 'Added to the group; TestFlight emails the invite.'
rescue StandardError => e
  puts "Adding the tester: #{e.message}"
end

puts 'Testers in the group:'
group.fetch_beta_testers.each { |t| puts "  #{t.email}  #{t.invite_type}  #{t.state}" } rescue puts "  (could not list: #{$!.message})"
puts 'Builds:'
app.get_builds(sort: '-uploadedDate', limit: 4, includes: 'preReleaseVersion').each do |b|
  puts "  #{b.pre_release_version&.version} (#{b.version})  #{b.processing_state}  encryption #{b.uses_non_exempt_encryption.inspect}"
end
