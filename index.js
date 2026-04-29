const { Client, GatewayIntentBits, Collection, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, REST, Routes, ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits, StringSelectMenuBuilder, ChannelType } = require('discord.js');
const { QuickDB } = require("quick.db");
const db = new QuickDB();
require('dotenv').config();

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.MessageContent
    ]
});

const GUILD_ID = process.env.GUILD_ID || '1489415379020152983';

const commands = [
    new SlashCommandBuilder()
        .setName('painel_vendas')
        .setDescription('Envia o painel de vendas profissional')
        .addStringOption(opt => opt.setName('banner').setDescription('Link da imagem/banner para o topo do painel').setRequired(false))
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
    
    new SlashCommandBuilder()
        .setName('produto')
        .setDescription('Gerenciar produtos')
        .addSubcommand(sub => sub.setName('criar').setDescription('Cria um novo produto')
            .addStringOption(opt => opt.setName('id').setDescription('ID único').setRequired(true))
            .addStringOption(opt => opt.setName('nome').setDescription('Nome do produto').setRequired(true))
            .addNumberOption(opt => opt.setName('preco').setDescription('Preço').setRequired(true))
            .addStringOption(opt => opt.setName('desc').setDescription('Descrição (Opcional)').setRequired(false)))
        .addSubcommand(sub => sub.setName('estoque').setDescription('Adiciona itens ao estoque')
            .addStringOption(opt => opt.setName('id').setDescription('ID do produto').setRequired(true)))
        .addSubcommand(sub => sub.setName('remover').setDescription('Deleta um produto')
            .addStringOption(opt => opt.setName('id').setDescription('ID do produto').setRequired(true)))
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    new SlashCommandBuilder()
        .setName('config')
        .setDescription('Configurações do bot')
        .addStringOption(opt => opt.setName('pix').setDescription('Chave PIX'))
        .addChannelOption(opt => opt.setName('logs').setDescription('Canal de logs'))
        .addChannelOption(opt => opt.setName('categoria').setDescription('Categoria para os carrinhos'))
        .addRoleOption(opt => opt.setName('cargo').setDescription('Cargo que o cliente receberá após a compra'))
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
].map(command => command.toJSON());

const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

client.once('ready', async () => {
    console.log(`🚀 Bot Ultimate logado como ${client.user.tag}!`);
    try {
        console.log('Iniciando registro de comandos slash...');
        await rest.put(Routes.applicationGuildCommands(client.user.id, GUILD_ID), { body: commands });
        console.log('✅ Comandos registrados com sucesso!');
    } catch (error) { 
        console.error('❌ Erro no registro de comandos:', error); 
    }
});

// Prevenir que o bot caia por erros não tratados
process.on('unhandledRejection', error => {
    console.error('Unhandled promise rejection:', error);
});

process.on('uncaughtException', error => {
    console.error('Uncaught exception:', error);
});

client.on('interactionCreate', async interaction => {
    try {
        const { guildId, user, guild } = interaction;

        if (interaction.isChatInputCommand()) {
            const { commandName, options } = interaction;

            if (commandName === 'config') {
                await interaction.deferReply({ ephemeral: true });
                const pix = options.getString('pix');
                const logs = options.getChannel('logs');
                const cat = options.getChannel('categoria');
                const role = options.getRole('cargo');
                if (pix) await db.set(`pix_${guildId}`, pix);
                if (logs) await db.set(`logs_${guildId}`, logs.id);
                if (cat) await db.set(`cat_${guildId}`, cat.id);
                if (role) await db.set(`role_${guildId}`, role.id);
                return interaction.editReply({ content: '✅ Configurações salvas!' });
            }

            if (commandName === 'produto') {
                const sub = options.getSubcommand();
                if (sub === 'criar') {
                    await interaction.deferReply({ ephemeral: true });
                    const id = options.getString('id');
                    const nome = options.getString('nome');
                    const preco = options.getNumber('preco');
                    const desc = options.getString('desc') || "Sem descrição disponível.";
                    await db.set(`prod_${guildId}_${id}`, { id, nome, preco, desc, estoque: [] });
                    return interaction.editReply({ content: `✅ Produto **${nome}** criado!` });
                }
                if (sub === 'estoque') {
                    const id = options.getString('id');
                    const prod = await db.get(`prod_${guildId}_${id}`);
                    if (!prod) return interaction.reply({ content: '❌ Produto não existe.', ephemeral: true });
                    const modal = new ModalBuilder().setCustomId(`add_stock_${id}`).setTitle(`Estoque: ${prod.nome}`);
                    const input = new TextInputBuilder().setCustomId('items').setLabel('Itens (um por linha)').setStyle(TextInputStyle.Paragraph).setRequired(true);
                    modal.addComponents(new ActionRowBuilder().addComponents(input));
                    return interaction.showModal(modal);
                }
                if (sub === 'remover') {
                    await interaction.deferReply({ ephemeral: true });
                    const id = options.getString('id');
                    await db.delete(`prod_${guildId}_${id}`);
                    return interaction.editReply({ content: `✅ Produto ${id} removido.` });
                }
            }

            if (commandName === 'painel_vendas') {
                await interaction.deferReply({ ephemeral: false });
                const banner = options.getString('banner');
                const allData = await db.all();
                const prods = allData.filter(i => i.id.startsWith(`prod_${guildId}_`)).map(p => p.value);
                if (prods.length === 0) return interaction.editReply({ content: '❌ Crie produtos primeiro!' });

                const embed = new EmbedBuilder()
                    .setTitle("🛒 LOJA PROFISSIONAL")
                    .setDescription("Selecione o produto que deseja comprar abaixo para abrir um carrinho.")
                    .setColor("#2b2d31");
                
                if (banner) embed.setImage(banner);

                const selectMenu = new StringSelectMenuBuilder()
                    .setCustomId('open_cart_menu')
                    .setPlaceholder('Escolha um produto...')
                    .addOptions(prods.map(p => ({
                        label: p.nome,
                        description: `💸 R$ ${p.preco.toFixed(2)} | 📦 Estoque: ${p.estoque.length}`,
                        value: p.id
                    })));

                const row = new ActionRowBuilder().addComponents(selectMenu);
                return interaction.editReply({ embeds: [embed], components: [row] });
            }
        }

        if (interaction.isStringSelectMenu()) {
            if (interaction.customId === 'open_cart_menu') {
                await interaction.deferReply({ ephemeral: true });
                const id = interaction.values[0];
                const prod = await db.get(`prod_${guildId}_${id}`);
                const catId = await db.get(`cat_${guildId}`);

                if (prod.estoque.length === 0) return interaction.editReply({ content: '❌ Este produto está sem estoque!' });

                try {
                    const channel = await guild.channels.create({
                        name: `🛒-${user.username}`,
                        type: ChannelType.GuildText,
                        parent: catId || null,
                        permissionOverwrites: [
                            { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
                            { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles] },
                            { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels] }
                        ]
                    });

                    const embed = new EmbedBuilder()
                        .setTitle("🛒 SEU CARRINHO")
                        .setDescription(`Produto: **${prod.nome}**\nValor: **R$ ${prod.preco.toFixed(2)}**\n\nGerencie seu carrinho abaixo ou envie o comprovante PIX.`)
                        .setColor("Blue");

                    const row = new ActionRowBuilder().addComponents(
                        new ButtonBuilder().setCustomId(`checkout_${id}`).setLabel('Pagar (PIX)').setStyle(ButtonStyle.Success),
                        new ButtonBuilder().setCustomId('close_cart').setLabel('Fechar Carrinho').setStyle(ButtonStyle.Danger)
                    );

                    await channel.send({ content: `${user}`, embeds: [embed], components: [row] });
                    return interaction.editReply({ content: `✅ Carrinho criado em ${channel}` });
                } catch (err) {
                    console.error('Erro ao criar canal:', err);
                    return interaction.editReply({ content: '❌ Erro ao criar o canal do carrinho. Verifique se o bot tem permissão de "Gerenciar Canais".' });
                }
            }
        }

        if (interaction.isButton()) {
            if (interaction.customId === 'close_cart') {
                await interaction.reply("O carrinho será fechado em 5 segundos...");
                setTimeout(() => interaction.channel.delete().catch(() => {}), 5000);
                return;
            }

            if (interaction.customId.startsWith('checkout_')) {
                const id = interaction.customId.replace('checkout_', '');
                const prod = await db.get(`prod_${guildId}_${id}`);
                const pix = await db.get(`pix_${guildId}`) || "Não configurada";

                const embed = new EmbedBuilder()
                    .setTitle("💳 PAGAMENTO PIX")
                    .setDescription(`Valor: **R$ ${prod.preco.toFixed(2)}**\nChave: \`${pix}\`\n\nEnvie o comprovante abaixo clicando no botão.`)
                    .setColor("Green");

                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(`send_proof_${id}`).setLabel('Enviar Comprovante').setStyle(ButtonStyle.Primary)
                );

                return interaction.reply({ embeds: [embed], components: [row], ephemeral: true });
            }

            if (interaction.customId.startsWith('send_proof_')) {
                const id = interaction.customId.replace('send_proof_', '');
                const modal = new ModalBuilder().setCustomId(`modal_proof_${id}`).setTitle('Comprovante de Pagamento');
                const input = new TextInputBuilder().setCustomId('proof').setLabel('ID da Transação ou Link da Imagem').setStyle(TextInputStyle.Short).setRequired(true);
                modal.addComponents(new ActionRowBuilder().addComponents(input));
                return interaction.showModal(modal);
            }

            if (interaction.customId.startsWith('approve_sale_')) {
                await interaction.deferReply({ ephemeral: true });
                const [, , uId, pId] = interaction.customId.split('_');
                const prod = await db.get(`prod_${guildId}_${pId}`);
                if (prod.estoque.length === 0) return interaction.editReply({ content: '❌ Estoque vazio!' });
                
                const item = prod.estoque.shift();
                await db.set(`prod_${guildId}_${pId}`, prod);
                
                const target = await client.users.fetch(uId);
                await target.send({ content: `✅ Compra aprovada! Produto: **${prod.nome}**\nEntrega: ${item}` }).catch(() => {});
                
                const roleId = await db.get(`role_${guildId}`);
                if (roleId) {
                    const member = await guild.members.fetch(uId).catch(() => null);
                    if (member) await member.roles.add(roleId).catch(() => {});
                }

                await interaction.message.delete().catch(() => {});
                return interaction.editReply({ content: `✅ Venda aprovada e enviada para <@${uId}>!` });
            }
            
            if (interaction.customId.startsWith('deny_sale_')) {
                const uId = interaction.customId.split('_')[2];
                const target = await client.users.fetch(uId);
                await target.send({ content: `❌ Sua compra foi recusada pelo administrador.` }).catch(() => {});
                await interaction.message.delete().catch(() => {});
                return interaction.reply({ content: `❌ Venda recusada.`, ephemeral: true });
            }
        }

        if (interaction.isModalSubmit()) {
            if (interaction.customId.startsWith('modal_proof_')) {
                await interaction.deferReply({ ephemeral: true });
                const id = interaction.customId.replace('modal_proof_', '');
                const proof = interaction.fields.getTextInputValue('proof');
                const prod = await db.get(`prod_${guildId}_${id}`);
                const logsId = await db.get(`logs_${guildId}`);

                if (!logsId) return interaction.editReply({ content: '❌ Logs não configurados.' });
                const logsChan = guild.channels.cache.get(logsId);

                const logEmbed = new EmbedBuilder()
                    .setTitle("🚨 PEDIDO AGUARDANDO APROVAÇÃO")
                    .addFields(
                        { name: "Cliente", value: `${user} (${user.id})` },
                        { name: "Produto", value: `${prod.nome}` },
                        { name: "Comprovante", value: `${proof}` }
                    )
                    .setColor("Yellow");

                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder().setCustomId(`approve_sale_${user.id}_${id}`).setLabel('Aprovar').setStyle(ButtonStyle.Success),
                    new ButtonBuilder().setCustomId(`deny_sale_${user.id}`).setLabel('Recusar').setStyle(ButtonStyle.Danger)
                );

                await logsChan.send({ embeds: [logEmbed], components: [row] });
                return interaction.editReply({ content: '✅ Comprovante enviado para análise!' });
            }

            if (interaction.customId.startsWith('add_stock_')) {
                await interaction.deferReply({ ephemeral: true });
                const id = interaction.customId.replace('add_stock_', '');
                const items = interaction.fields.getTextInputValue('items').split('\n').filter(i => i.trim() !== '');
                const prod = await db.get(`prod_${guildId}_${id}`);
                prod.estoque.push(...items);
                await db.set(`prod_${guildId}_${id}`, prod);
                return interaction.editReply({ content: `✅ ${items.length} itens adicionados!` });
            }
        }
    } catch (e) { 
        console.error('ERRO CRÍTICO:', e);
    }
});

client.login(process.env.DISCORD_TOKEN);
